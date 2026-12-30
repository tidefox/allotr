import {
  adjustmentVersions,
  entryLineage,
  isAdjustmentVersion,
  transactionId,
  type AdjustmentHistory,
  type TransactionId,
  type TransactionKind,
} from '@allotr/core';
import type { Db } from './store.ts';

// Balance adjustments (ADR 0043): which entries are one, how a
// reconciliation follows the versions of its adjustment, and which old
// categories only adjustments use. The rule itself is core's.

/** A restored copy is stored under this idempotency key. */
export const restoreKeyPrefix = 'restore:';

export function restoreKey(id: string): string {
  return `${restoreKeyPrefix}${id}`;
}

/** The entry each version took the place of, by an edit or a restore. */
export async function previousVersions(
  db: Db,
  userId: string,
): Promise<Map<TransactionId, TransactionId>> {
  const [replaced, restored] = await Promise.all([
    db
      .selectFrom('transaction_replacements')
      .select(['replacement_id', 'original_id'])
      .where('user_id', '=', userId)
      .execute(),
    db
      .selectFrom('transactions')
      .select(['id', 'idempotency_key'])
      .where('user_id', '=', userId)
      .where('idempotency_key', 'like', `${restoreKeyPrefix}%`)
      .execute(),
  ]);
  return new Map([
    ...replaced.map(
      (row) =>
        [
          transactionId(row.replacement_id),
          transactionId(row.original_id),
        ] as const,
    ),
    ...restored.map(
      (row) =>
        [
          transactionId(row.id),
          transactionId(
            (row.idempotency_key ?? '').slice(restoreKeyPrefix.length),
          ),
        ] as const,
    ),
  ]);
}

/** What the rule reads about the entries `ids`. */
async function historyOf(
  db: Db,
  userId: string,
  ids: readonly string[],
  previous: ReadonlyMap<TransactionId, TransactionId>,
): Promise<AdjustmentHistory> {
  const [entries, lines] = await Promise.all([
    db
      .selectFrom('transactions')
      .select(['id', 'kind', 'category_id'])
      .where('user_id', '=', userId)
      .where('id', 'in', ids)
      .execute(),
    db
      .selectFrom('postings')
      .select(['transaction_id', 'category_id'])
      .where('user_id', '=', userId)
      .where('transaction_id', 'in', ids)
      .where('category_id', 'is not', null)
      .execute(),
  ]);
  const byId = new Map(entries.map((row) => [row.id, row]));
  const lineCategory = new Map(
    lines.map((row) => [row.transaction_id, row.category_id]),
  );
  return {
    previousOf: (id) => previous.get(id),
    categoryOf: (id) =>
      byId.get(id)?.category_id ?? lineCategory.get(id) ?? null,
    kindOf: (id) => byId.get(id)?.kind as TransactionKind | undefined,
  };
}

/**
 * The entries reconciling posted to make up a difference, their earlier
 * versions while still unexplained, and the undos of all of them. Found
 * through the reconciliations that link to them, never by category.
 */
export async function loadAdjustments(
  db: Db,
  userId: string,
): Promise<Set<TransactionId>> {
  const rows = await db
    .selectFrom('reconciliations')
    .select('adjustment_transaction_id as id')
    .where('user_id', '=', userId)
    .where('adjustment_transaction_id', 'is not', null)
    .execute();
  const linked = rows.flatMap((row) =>
    row.id === null ? [] : [transactionId(row.id)],
  );
  if (linked.length === 0) return new Set();
  const previous = await previousVersions(db, userId);
  const chains = linked.flatMap((id) =>
    entryLineage(id, (each) => previous.get(each)),
  );
  const found = adjustmentVersions(
    linked,
    await historyOf(db, userId, chains, previous),
  );
  const undos = await db
    .selectFrom('transactions')
    .select('id')
    .where('user_id', '=', userId)
    .where('reverses_id', 'in', [...found])
    .execute();
  for (const { id } of undos) found.add(transactionId(id));
  return found;
}

/** What an entry did to one account, and on which day. */
async function effectOn(
  db: Db,
  userId: string,
  id: string,
  accountId: string,
): Promise<string> {
  const [entry, postings] = await Promise.all([
    db
      .selectFrom('transactions')
      .select('occurred_on')
      .where('user_id', '=', userId)
      .where('id', '=', id)
      .executeTakeFirstOrThrow(),
    db
      .selectFrom('postings')
      .select('amount_minor')
      .where('user_id', '=', userId)
      .where('transaction_id', '=', id)
      .where('account_id', '=', accountId)
      .execute(),
  ]);
  const sum = postings.reduce((total, p) => total + p.amount_minor, 0);
  return `${entry.occurred_on} ${String(sum)}`;
}

/**
 * Keeps a reconciliation with its adjustment when `copyId` takes the place
 * of `originalId` (an edit, going back to a version, or a restore), inside
 * the caller's database transaction:
 *
 * - a copy that moves the account by the same amount on the same day and is
 *   still an adjustment takes the link over;
 * - one that does so but was given a category explains the difference: the
 *   account stays reconciled;
 * - any other change takes the reconciliation back, as undoing does.
 */
export async function carryAdjustment(
  db: Db,
  userId: string,
  originalId: string,
  copyId: string,
): Promise<void> {
  const previous = await previousVersions(db, userId);
  const previousOf = (id: TransactionId) => previous.get(id);
  const versions = entryLineage(transactionId(originalId), previousOf);
  const rows = await db
    .selectFrom('reconciliations')
    .select(['id', 'account_id', 'adjustment_transaction_id as linked'])
    .where('user_id', '=', userId)
    .where('adjustment_transaction_id', 'in', versions)
    .execute();
  for (const row of rows) {
    if (row.linked === null) continue;
    const linked = transactionId(row.linked);
    const lineage = entryLineage(linked, previousOf);
    const history = await historyOf(db, userId, [...lineage, copyId], previous);
    const same =
      (await effectOn(db, userId, copyId, row.account_id)) ===
      (await effectOn(db, userId, linked, row.account_id));
    const adjusts = isAdjustmentVersion(
      transactionId(copyId),
      lineage,
      history,
    );
    // An explained difference stays explained whatever happens to the
    // entry that explains it, until it is made an adjustment again.
    if (!adjusts && linked !== originalId) continue;
    await db
      .updateTable('reconciliations')
      .set(
        adjusts && same
          ? { adjustment_transaction_id: copyId, explained: 0 }
          : { explained: same ? 1 : 0 },
      )
      .where('user_id', '=', userId)
      .where('id', '=', row.id)
      .execute();
  }
}

/**
 * Categories only adjustments use, such as the ones older ledgers filed
 * them under. They are left out of pickers, category lists and exports;
 * one with any other entry, a subcategory, a budget, a bill or a category
 * merged into it is never among them.
 */
export async function adjustmentOnlyCategories(
  db: Db,
  userId: string,
): Promise<Set<string>> {
  const adjustments = [...(await loadAdjustments(db, userId))];
  if (adjustments.length === 0) return new Set();
  const filed = await db
    .selectFrom('transactions')
    .select('category_id as id')
    .where('user_id', '=', userId)
    .where('id', 'in', adjustments)
    .where('category_id', 'is not', null)
    .distinct()
    .execute();
  const candidates = filed.flatMap((row) => row.id ?? []);
  if (candidates.length === 0) return new Set();
  const used = await db
    .selectFrom('transactions')
    .select('category_id as id')
    .where('user_id', '=', userId)
    .where('category_id', 'in', candidates)
    .where('id', 'not in', adjustments)
    .union(
      db
        .selectFrom('postings')
        .select('category_id as id')
        .where('user_id', '=', userId)
        .where('category_id', 'in', candidates)
        .where('transaction_id', 'not in', adjustments),
    )
    .union(
      db
        .selectFrom('categories')
        .select('parent_id as id')
        .where('user_id', '=', userId)
        .where('parent_id', 'in', candidates),
    )
    .union(
      db
        .selectFrom('categories')
        .select('merged_into_id as id')
        .where('user_id', '=', userId)
        .where('merged_into_id', 'in', candidates),
    )
    .union(
      db
        .selectFrom('budgets')
        .select('category_id as id')
        .where('user_id', '=', userId)
        .where('category_id', 'in', candidates),
    )
    .union(
      db
        .selectFrom('bills')
        .select('category_id as id')
        .where('user_id', '=', userId)
        .where('category_id', 'in', candidates),
    )
    .union(
      db
        .selectFrom('categories')
        .select('id')
        .where('user_id', '=', userId)
        .where('id', 'in', candidates)
        .where('is_paycheck', '=', 1),
    )
    .execute();
  const hidden = new Set(candidates);
  for (const { id } of used) if (id !== null) hidden.delete(id);
  return hidden;
}
