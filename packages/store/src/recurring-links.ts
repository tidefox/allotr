import type { EntryNotice, LocalDate } from '@allotr/shared';
import { sql } from 'kysely';
import type { Db } from './store.ts';

// Keeping a repeating entry's logged date with its entry (docs/domain.md
// "Recurring entries"), as a bill's payment mark is kept (ADR 0047). A date
// is logged only while its entry is in effect; an edit, restore or revert
// moves it to the new version when that one is still the same kind of entry.
// Kept apart from the recurring module so that recording entries can use it.

/** True for a logged date whose entry is no longer in effect. */
export const lapsedByUndo = sql<boolean>`EXISTS (
  SELECT 1 FROM transactions AS undo
  WHERE undo.user_id = recurring_dates.user_id
    AND undo.reverses_id = recurring_dates.transaction_id
)`;

// What an entry is, and the accounts of the user money reached through it.
async function shapeOf(db: Db, userId: string, id: string) {
  const rows = await db
    .selectFrom('postings')
    .innerJoin('accounts', 'accounts.id', 'postings.account_id')
    .innerJoin('transactions', 'transactions.id', 'postings.transaction_id')
    .select([
      'transactions.kind',
      'postings.account_id',
      'postings.amount_minor',
    ])
    .where('postings.user_id', '=', userId)
    .where('postings.transaction_id', '=', id)
    .where('accounts.system_role', 'is', null)
    .execute();
  return {
    kind: rows[0]?.kind,
    into: new Set(
      rows.filter((r) => r.amount_minor > 0).map((r) => r.account_id),
    ),
  };
}

/**
 * Call after `toId` took the place of `currentId`, in the same transaction.
 * `sourceId` is the version `toId` copies, when a restore or revert brings an
 * earlier one back: its own date counts again if it is still free. The date
 * follows when the new version is of the template's kind and money still
 * reaches the template's account, or the one the old version reached.
 * Otherwise it is open again, and a notice says so.
 */
export async function carryRecurring(
  db: Db,
  userId: string,
  currentId: string,
  toId: string,
  sourceId: string = currentId,
): Promise<EntryNotice[]> {
  const next = await shapeOf(db, userId, toId);
  const notices: EntryNotice[] = [];
  for (const fromId of new Set([currentId, sourceId])) {
    const row = await db
      .selectFrom('recurring_dates as d')
      .innerJoin('recurring as r', 'r.id', 'd.recurring_id')
      .select([
        'd.recurring_id',
        'd.due_on',
        'r.kind',
        'r.account_id',
        'r.to_account_id',
      ])
      .where('d.user_id', '=', userId)
      .where('d.transaction_id', '=', fromId)
      .executeTakeFirst();
    if (row === undefined) continue;
    const before = await shapeOf(db, userId, fromId);
    const into = row.to_account_id ?? row.account_id;
    const fits =
      next.kind === row.kind &&
      (next.into.has(into) || [...before.into].some((a) => next.into.has(a)));
    if (!fits) {
      // Only a date that was logged until now is news to the user.
      if (fromId === currentId) {
        notices.push({
          code: 'recurring_unlinked',
          recurringId: row.recurring_id,
          dueOn: row.due_on as LocalDate,
          message: `This entry no longer logs the repeating ${row.kind} due ${row.due_on}, so that date is open again.`,
        });
      }
      continue;
    }
    await db
      .updateTable('recurring_dates')
      .set({ transaction_id: toId })
      .where('user_id', '=', userId)
      .where('recurring_id', '=', row.recurring_id)
      .where('due_on', '=', row.due_on)
      .execute();
    // One entry logs at most one date.
    return [];
  }
  return notices;
}
