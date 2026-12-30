import type { EntryNotice, LocalDate } from '@allotr/shared';
import { sql } from 'kysely';
import type { Db } from './store.ts';

// Keeping a bill's payment mark with the entry that paid it (docs/domain.md
// "Daily usable", ADR 0047). A mark that links an entry stands only while
// that entry does: once the entry is undone or replaced the mark no longer
// counts, and the due date is open. An edit, split, restore or revert moves
// the mark to the new version when that one still paid the bill. Kept apart
// from the bill module so that recording entries can use it.

/** True for a payment mark whose linked entry is no longer in effect. */
export const unlinkedByUndo = sql<boolean>`EXISTS (
  SELECT 1 FROM transactions AS undo
  WHERE undo.user_id = bill_payments.user_id
    AND undo.reverses_id = bill_payments.transaction_id
)`;

/**
 * Removes the mark of a due date that no longer counts, so that it can be
 * marked anew.
 */
export async function dropLapsedPayment(
  db: Db,
  userId: string,
  billId: string,
  dueOn: LocalDate,
): Promise<void> {
  await db
    .deleteFrom('bill_payments')
    .where('user_id', '=', userId)
    .where('bill_id', '=', billId)
    .where('due_on', '=', dueOn)
    .where(unlinkedByUndo)
    .execute();
}

// The accounts an entry took money out of, and its date.
async function outflowOf(db: Db, userId: string, id: string) {
  const rows = await db
    .selectFrom('postings')
    .innerJoin('transactions', 'transactions.id', 'postings.transaction_id')
    .select(['postings.account_id', 'transactions.occurred_on'])
    .where('postings.user_id', '=', userId)
    .where('postings.transaction_id', '=', id)
    .where('postings.amount_minor', '<', 0)
    .execute();
  return {
    accounts: new Set(rows.map((row) => row.account_id)),
    on: rows[0]?.occurred_on,
  };
}

// The suggestions turned down for a version hold for the next one too.
async function carryDismissals(
  db: Db,
  userId: string,
  fromId: string,
  toId: string,
): Promise<void> {
  const rows = await db
    .selectFrom('bill_match_dismissals')
    .select(['bill_id', 'due_on', 'created_at'])
    .where('user_id', '=', userId)
    .where('transaction_id', '=', fromId)
    .execute();
  if (rows.length === 0) return;
  await db
    .insertInto('bill_match_dismissals')
    .values(
      rows.map((row) => ({ ...row, user_id: userId, transaction_id: toId })),
    )
    .onConflict((conflict) => conflict.doNothing())
    .execute();
}

/**
 * Call after `toId` took the place of `currentId`, in the same transaction.
 * `sourceId` is the version `toId` copies, when a restore or revert brings an
 * earlier one back: its own mark counts again if the due date is still free.
 * The mark follows when the new version took money from the bill's account,
 * or from the account the old one paid from (the bill may have moved since).
 * Otherwise the due date opens, and a notice says so.
 */
export async function carryBillPayment(
  db: Db,
  userId: string,
  currentId: string,
  toId: string,
  sourceId: string = currentId,
): Promise<EntryNotice[]> {
  const next = await outflowOf(db, userId, toId);
  const notices: EntryNotice[] = [];
  for (const fromId of new Set([currentId, sourceId])) {
    await carryDismissals(db, userId, fromId, toId);
    const row = await db
      .selectFrom('bill_payments')
      .innerJoin('bills', 'bills.id', 'bill_payments.bill_id')
      .select([
        'bill_payments.id',
        'bill_payments.bill_id',
        'bill_payments.due_on',
        'bill_payments.paid_on',
        'bills.account_id',
        'bills.name',
      ])
      .where('bill_payments.user_id', '=', userId)
      .where('bill_payments.transaction_id', '=', fromId)
      .executeTakeFirst();
    if (row === undefined) continue;
    const before = await outflowOf(db, userId, fromId);
    const fits =
      next.accounts.has(row.account_id) ||
      [...before.accounts].some((account) => next.accounts.has(account));
    if (!fits) {
      // Only a mark that counted until now is news to the user.
      if (fromId === currentId) {
        notices.push({
          code: 'bill_payment_unlinked',
          billId: row.bill_id,
          dueOn: row.due_on as LocalDate,
          message: `${row.name}, due ${row.due_on}, is no longer paid by this entry, so it is open again.`,
        });
      }
      continue;
    }
    await db
      .updateTable('bill_payments')
      .set({
        transaction_id: toId,
        // A mark dated with its entry moves with it.
        paid_on:
          row.paid_on === before.on && next.on !== undefined
            ? next.on
            : row.paid_on,
      })
      .where('user_id', '=', userId)
      .where('id', '=', row.id)
      .execute();
    // One entry pays at most one due date.
    return [];
  }
  return notices;
}
