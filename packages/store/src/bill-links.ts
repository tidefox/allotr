import { billDue, type BillDueState } from '@allotr/core';
import type { EntryNotice, LocalDate } from '@allotr/shared';
import { loadBillRows, toBill, unlinkedByUndo } from './bill-rows.ts';
import type { Db } from './store.ts';

export { unlinkedByUndo } from './bill-rows.ts';

// Keeping a bill's payment marks with the entries that paid them
// (docs/domain.md "Daily usable" and "Bill parts", ADR 0047, ADR 0051). A
// mark that links an entry stands only while that entry does: once the entry
// is undone or replaced the mark no longer counts, and what it paid is open.
// An edit, split, restore or revert moves the marks to the new version when
// that one still paid the bills. Kept apart from the bill module so that
// recording entries can use it.

/**
 * Removes the marks of a due date that no longer count, so that it can be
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

/** Where a due date stands by the marks that count. */
export async function dueState(
  db: Db,
  userId: string,
  billId: string,
  dueOn: LocalDate,
): Promise<BillDueState | undefined> {
  const [found] = await loadBillRows(db, userId, { id: billId });
  return found === undefined ? undefined : billDue(toBill(found), dueOn);
}

/** Notes what the parts of a due date have to reach, on all of them. */
export async function noteDue(
  db: Db,
  userId: string,
  billId: string,
  dueOn: LocalDate,
  dueMinor: number,
): Promise<void> {
  await db
    .updateTable('bill_payments')
    .set({ due_minor: dueMinor })
    .where('user_id', '=', userId)
    .where('bill_id', '=', billId)
    .where('due_on', '=', dueOn)
    .where('amount_minor', 'is not', null)
    .execute();
}

/**
 * Once the parts of a due date reach what it amounts to, that amount is
 * noted, so a later change of the bill or of an earlier payment does not
 * open it again.
 */
export async function noteIfReached(
  db: Db,
  userId: string,
  billId: string,
  dueOn: LocalDate,
): Promise<void> {
  const state = await dueState(db, userId, billId, dueOn);
  if (state?.settled !== true) return;
  if (state.payments.every((p) => p.part == null || p.due != null)) return;
  await noteDue(db, userId, billId, dueOn, state.target.amountMinor);
}

// What an entry took out of each account, and its date.
async function outflowOf(db: Db, userId: string, id: string) {
  const rows = await db
    .selectFrom('postings')
    .innerJoin('transactions', 'transactions.id', 'postings.transaction_id')
    .select([
      'postings.account_id',
      'postings.amount_minor',
      'postings.currency',
      'transactions.occurred_on',
    ])
    .where('postings.user_id', '=', userId)
    .where('postings.transaction_id', '=', id)
    .where('postings.amount_minor', '<', 0)
    .execute();
  const took = new Map<string, { minor: number; currency: string }>();
  for (const row of rows) {
    took.set(row.account_id, {
      minor: (took.get(row.account_id)?.minor ?? 0) - row.amount_minor,
      currency: row.currency,
    });
  }
  return { took, on: rows[0]?.occurred_on };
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
 * earlier one back: its own marks count again if the due dates are still
 * free. The marks follow when the new version took money from the bills'
 * account, or from the account the old one paid from (a bill may have moved
 * since). Otherwise the due dates open, and notices say so.
 *
 * An entry that paid several due dates has to add up to them: when the new
 * version took another total, how to divide it is not guessed, and they all
 * open. A single part follows the new amount.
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
    const rows = await db
      .selectFrom('bill_payments')
      .innerJoin('bills', 'bills.id', 'bill_payments.bill_id')
      .select([
        'bill_payments.id',
        'bill_payments.bill_id',
        'bill_payments.due_on',
        'bill_payments.paid_on',
        'bill_payments.amount_minor',
        'bill_payments.currency',
        'bill_payments.due_minor',
        'bills.account_id',
        'bills.name',
      ])
      .where('bill_payments.user_id', '=', userId)
      .where('bill_payments.transaction_id', '=', fromId)
      .orderBy('bill_payments.due_on')
      .orderBy('bills.name')
      .execute();
    const [first] = rows;
    if (first === undefined) continue;
    const before = await outflowOf(db, userId, fromId);
    const fits = rows.every(
      (row) =>
        next.took.has(row.account_id) ||
        [...before.took.keys()].some((account) => next.took.has(account)),
    );
    // The account the parts came from: the bill's, or the one it had then.
    const account = next.took.has(first.account_id)
      ? first.account_id
      : [...before.took.keys()].find((id) => next.took.has(id));
    const now = next.took.get(account ?? '');
    const then = before.took.get(account ?? '') ?? [...before.took.values()][0];
    const stated = first.amount_minor !== null;
    const sameTotal =
      now?.minor === then?.minor && now?.currency === then?.currency;
    const sameCurrency = now?.currency === first.currency;
    const keeps =
      fits && (!stated || (sameCurrency && (sameTotal || rows.length === 1)));
    if (!keeps) {
      // Only a mark that counted until now is news to the user.
      if (fromId !== currentId) continue;
      for (const row of rows) {
        const what = `${row.name}, due ${row.due_on},`;
        notices.push({
          code: 'bill_payment_unlinked',
          billId: row.bill_id,
          dueOn: row.due_on as LocalDate,
          message: fits
            ? `${what} is open again: the entry's amount no longer matches what it paid. Link the entry again if it still paid it.`
            : `${what} is no longer paid by this entry, so it is open again.`,
        });
      }
      continue;
    }
    for (const row of rows) {
      // The one entry that settles a due date alone settles it still,
      // whatever it takes now.
      const changed = stated && !sameTotal ? now?.minor : undefined;
      const alone =
        changed !== undefined &&
        row.due_minor === row.amount_minor &&
        (await db
          .selectFrom('bill_payments')
          .select('id')
          .where('user_id', '=', userId)
          .where('bill_id', '=', row.bill_id)
          .where('due_on', '=', row.due_on)
          .where('id', '!=', row.id)
          .where((eb) => eb.not(unlinkedByUndo))
          .executeTakeFirst()) === undefined;
      await db
        .updateTable('bill_payments')
        .set({
          transaction_id: toId,
          ...(changed === undefined ? {} : { amount_minor: changed }),
          ...(alone ? { due_minor: changed } : {}),
          // A mark dated with its entry moves with it.
          paid_on:
            row.paid_on === before.on && next.on !== undefined
              ? next.on
              : row.paid_on,
        })
        .where('user_id', '=', userId)
        .where('id', '=', row.id)
        .execute();
      if (stated) {
        await noteIfReached(db, userId, row.bill_id, row.due_on as LocalDate);
      }
    }
    return [];
  }
  return notices;
}
