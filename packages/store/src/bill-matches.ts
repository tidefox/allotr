import {
  billId,
  dismissalKey,
  MATCH_DAYS_LATE,
  matchBillPayments,
  openDueDates,
  payeeId,
  payingEntries,
  paymentEvidence,
  accountId,
  categoryId,
  transactionId,
  type MatchBill,
  type OpenDue,
  type PayingEntry,
} from '@allotr/core';
import {
  daysBetween,
  money,
  type BillCandidatesView,
  type BillMatchEntryView,
  type BillMatchView,
  type CreateBillDismissalBody,
  type LocalDate,
} from '@allotr/shared';
import type { Kysely } from 'kysely';
import type { DB } from './schema.ts';
import { RequestProblem } from './domain-errors.ts';
import { entryPayee, payeeBook } from './payees.ts';
import { userToday, type Db } from './store.ts';
import { loadView } from './today.ts';

// Suggestions of which logged expense paid which bill (docs/domain.md
// "Matching a bill payment"). The rule is core's; this reads what it needs
// and remembers what the user turned down. Nothing here links an entry:
// that is `payBill`, when the user confirms.

/** How many other linkable entries a due date offers. */
const OTHERS_SHOWN = 6;

// The date in a user's zone, the view, and what matching says about bills.
async function loadMatching(db: Db, userId: string, now: Date) {
  const [{ view }, today, bills, book, dismissals] = await Promise.all([
    loadView(db, userId),
    userToday(db, userId, now),
    db
      .selectFrom('bills')
      .select(['id', 'name', 'account_id', 'category_id'])
      .where('user_id', '=', userId)
      .where('active', '=', 1)
      .execute(),
    payeeBook(db, userId),
    db
      .selectFrom('bill_match_dismissals')
      .select(['bill_id', 'due_on', 'transaction_id'])
      .where('user_id', '=', userId)
      .execute(),
  ]);
  const says: MatchBill[] = bills.map((bill) => ({
    id: billId(bill.id),
    name: bill.name,
    accountId: accountId(bill.account_id),
    categoryId: bill.category_id === null ? null : categoryId(bill.category_id),
  }));
  const payees = new Map(
    view.ledger.flatMap((t) => {
      const name =
        t.payeeId === null ? undefined : entryPayee(book, t.payeeId)?.name;
      return name === undefined ? [] : [[payeeId(t.payeeId ?? ''), name]];
    }),
  );
  return {
    view,
    bills: says,
    // One dated ahead has taken nothing yet, so nothing counts twice.
    entries: payingEntries(view, payees).filter((entry) => entry.on <= today),
    dues: openDueDates(view, says, today),
    payees,
    dismissed: new Set(
      dismissals.map((row) =>
        dismissalKey({
          billId: billId(row.bill_id),
          dueOn: row.due_on as LocalDate,
          entryId: transactionId(row.transaction_id),
        }),
      ),
    ),
  };
}

const entryView = (entry: PayingEntry, due: OpenDue): BillMatchEntryView => ({
  id: entry.id,
  occurredOn: entry.on,
  note: entry.note,
  payee: entry.payee,
  amount: entry.took.get(due.accountId) ?? money(0, due.amount.currency),
});

/** Every suggestion there is, one at most per entry and per due date. */
export async function listBillMatches(
  db: Db,
  userId: string,
  now: Date,
): Promise<BillMatchView[]> {
  const { entries, dues, dismissed } = await loadMatching(db, userId, now);
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  return matchBillPayments(entries, dues, dismissed).flatMap((match) => {
    const entry = byId.get(match.entryId);
    const due = dues.find(
      (d) => d.billId === match.billId && d.dueOn === match.dueOn,
    );
    return entry === undefined || due === undefined
      ? []
      : [
          {
            billId: match.billId,
            billName: due.name,
            dueOn: match.dueOn,
            entry: entryView(entry, due),
          },
        ];
  });
}

/**
 * What the user can link to one open due date: the entries that look like its
 * payment, and of the other ones the linking rules accept that are dated
 * near it, those closest to its amount.
 */
export async function billCandidates(
  db: Db,
  userId: string,
  id: string,
  dueOn: LocalDate,
  now: Date,
): Promise<BillCandidatesView> {
  const { view, entries, dues, dismissed, payees } = await loadMatching(
    db,
    userId,
    now,
  );
  const due = dues.find((d) => d.billId === id && d.dueOn === dueOn);
  if (due === undefined) {
    throw new RequestProblem(
      404,
      'open_due_date_not_found',
      'There is no open due date of this bill on that day.',
    );
  }
  const distance = (on: LocalDate) => Math.abs(daysBetween(dueOn, on));
  const nearest = (a: PayingEntry, b: PayingEntry) =>
    distance(a.on) - distance(b.on) ||
    a.on.localeCompare(b.on) ||
    a.id.localeCompare(b.id);
  const likely = entries
    .filter(
      (entry) =>
        paymentEvidence(entry, due) !== null &&
        !dismissed.has(
          dismissalKey({ billId: due.billId, dueOn, entryId: entry.id }),
        ),
    )
    .sort(nearest);
  // The nearest amount first: that is how a payment is recognised here.
  const off = (entry: PayingEntry) =>
    Math.abs(
      (entry.took.get(due.accountId)?.amountMinor ?? 0) -
        due.amount.amountMinor,
    );
  // The linking rules: in effect, took money from the bill's account, not an
  // adjustment, pays no other due date.
  const reversed = new Set(view.ledger.map((t) => t.reversesId));
  const paying = new Set(
    view.bills.flatMap((bill) => bill.payments.map((p) => p.transactionId)),
  );
  const shown = new Set(likely.map((entry) => entry.id));
  const others = view.ledger
    .flatMap((t): PayingEntry[] => {
      if (
        distance(t.occurredOn) > MATCH_DAYS_LATE ||
        t.reversesId !== null ||
        reversed.has(t.id) ||
        paying.has(t.id) ||
        shown.has(t.id) ||
        view.reconcileAdjustments?.has(t.id) === true
      ) {
        return [];
      }
      const amount = t.postings
        .filter((p) => p.accountId === due.accountId)
        .reduce((sum, p) => sum - Math.min(0, p.amount.amountMinor), 0);
      if (amount === 0) return [];
      return [
        {
          id: t.id,
          on: t.occurredOn,
          createdAt: t.createdAt,
          note: t.note,
          payee: t.payeeId === null ? null : (payees.get(t.payeeId) ?? null),
          categoryId: t.categoryId,
          took: new Map([[due.accountId, money(amount, due.amount.currency)]]),
        },
      ];
    })
    .sort((a, b) => off(a) - off(b) || nearest(a, b))
    .slice(0, OTHERS_SHOWN);
  return {
    likely: likely.map((entry) => entryView(entry, due)),
    others: others.map((entry) => entryView(entry, due)),
  };
}

/** Remembers that an entry is not what paid a due date. */
export async function insertBillDismissal(
  db: Db,
  userId: string,
  id: string,
  body: CreateBillDismissalBody,
  now: Date,
): Promise<void> {
  const [bill, entry] = await Promise.all([
    db
      .selectFrom('bills')
      .select('id')
      .where('user_id', '=', userId)
      .where('id', '=', id)
      .executeTakeFirst(),
    db
      .selectFrom('transactions')
      .select('id')
      .where('user_id', '=', userId)
      .where('id', '=', body.transactionId)
      .executeTakeFirst(),
  ]);
  if (bill === undefined) {
    throw new RequestProblem(404, 'bill_not_found', 'There is no such bill.');
  }
  if (entry === undefined) {
    throw new RequestProblem(
      404,
      'transaction_not_found',
      'There is no such entry.',
    );
  }
  await db
    .insertInto('bill_match_dismissals')
    .values({
      user_id: userId,
      bill_id: id,
      due_on: body.dueOn,
      transaction_id: body.transactionId,
      created_at: now.toISOString(),
    })
    .onConflict((conflict) => conflict.doNothing())
    .execute();
}

export async function dismissBillMatch(
  db: Kysely<DB>,
  userId: string,
  id: string,
  body: CreateBillDismissalBody,
  now: Date,
): Promise<void> {
  await db
    .transaction()
    .execute((trx) => insertBillDismissal(trx, userId, id, body, now));
}
