import {
  addDays,
  daysBetween,
  money,
  spellingKey,
  type LocalDate,
  type Money,
} from '@allotr/shared';
import type {
  AccountId,
  CategoryId,
  PayeeId,
  TransactionId,
} from '../ledger/types.ts';
import { adjustmentEntries } from './adjustments.ts';
import { billWindow, cyclesOf } from './cycles.ts';
import { billAmount, billDue, billPaid } from './bill-dues.ts';
import { billDueDates } from './policies.ts';
import { categoryAmounts, isRefund, liveRefunds } from './refunds.ts';
import type { BillId, LedgerView } from './types.ts';

// Which recorded expense probably paid which open bill due date
// (docs/domain.md "Matching a bill payment", ADR 0047). It only suggests:
// nothing here, or anywhere, links an entry by itself. The matching reads
// plain entries and due dates, so entries from any source can be asked about.

/** An entry may be dated up to this many days before the due date. */
export const MATCH_DAYS_EARLY = 7;
/** And up to this many days after it, for a late payment. */
export const MATCH_DAYS_LATE = 31;
/** An amount is close to the reserve when within this share of it. */
export const MATCH_CLOSE_PERCENT = 10;

/** An expense that could have paid a bill. */
export type PayingEntry = Readonly<{
  id: TransactionId;
  on: LocalDate;
  createdAt: string;
  note: string | null;
  payee: string | null;
  /** Null for a split over several categories. */
  categoryId: CategoryId | null;
  /** What it took, by account. */
  took: ReadonlyMap<AccountId, Money>;
}>;

/** A due date that is neither paid nor skipped, with what the bill says. */
export type OpenDue = Readonly<{
  billId: BillId;
  dueOn: LocalDate;
  name: string;
  /** The account the bill is paid from. */
  accountId: AccountId;
  categoryId: CategoryId | null;
  /** What the due date reserves, in the account's currency. */
  amount: Money;
  /** The amount changes from payment to payment (a price elsewhere). */
  variable: boolean;
}>;

export type BillMatch = Readonly<{
  billId: BillId;
  dueOn: LocalDate;
  entryId: TransactionId;
}>;

export const dismissalKey = (match: BillMatch): string =>
  `${match.billId}|${match.dueOn}|${match.entryId}`;

type Evidence = Readonly<{
  /** The note or payee is the bill's name. */
  named: boolean;
  exact: boolean;
  /** Days between the entry and the due date, either way. */
  distance: number;
}>;

/**
 * Why `entry` looks like the payment of `due`; null when it does not. It
 * needs the bill's account and a date near the due date, and then either the
 * bill's name with a close amount, or the bill's category with the exact
 * amount (for a bill whose amount varies, a close one). Never the amount
 * alone.
 */
export function paymentEvidence(
  entry: PayingEntry,
  due: OpenDue,
): Evidence | null {
  const took = entry.took.get(due.accountId);
  if (took?.currency !== due.amount.currency) return null;
  const late = daysBetween(due.dueOn, entry.on);
  if (late < -MATCH_DAYS_EARLY || late > MATCH_DAYS_LATE) return null;
  const exact = took.amountMinor === due.amount.amountMinor;
  const close =
    Math.abs(took.amountMinor - due.amount.amountMinor) * 100 <=
    due.amount.amountMinor * MATCH_CLOSE_PERCENT;
  const name = spellingKey(due.name);
  const named =
    name !== null &&
    (spellingKey(entry.note) === name || spellingKey(entry.payee) === name);
  const categorised =
    due.categoryId !== null && entry.categoryId === due.categoryId;
  const fits = due.variable ? close : exact;
  if (!(named && close) && !(categorised && fits)) return null;
  return { named, exact, distance: Math.abs(late) };
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The suggestions: at most one for each entry and one for each due date. A
 * named match goes before one by category, then the nearest due date, then
 * the oldest open one, then the exact amount; the entry's date, time of
 * recording and IDs settle the rest, so the order of the input never does.
 * A dismissed pair is left out before any of this.
 */
export function matchBillPayments(
  entries: readonly PayingEntry[],
  dues: readonly OpenDue[],
  dismissed: ReadonlySet<string> = new Set(),
): BillMatch[] {
  const pairs = entries.flatMap((entry) =>
    dues.flatMap((due) => {
      const evidence = paymentEvidence(entry, due);
      const match = {
        billId: due.billId,
        dueOn: due.dueOn,
        entryId: entry.id,
      };
      return evidence === null || dismissed.has(dismissalKey(match))
        ? []
        : [{ entry, match, evidence }];
    }),
  );
  pairs.sort(
    (a, b) =>
      Number(b.evidence.named) - Number(a.evidence.named) ||
      a.evidence.distance - b.evidence.distance ||
      compare(a.match.dueOn, b.match.dueOn) ||
      Number(b.evidence.exact) - Number(a.evidence.exact) ||
      compare(a.entry.on, b.entry.on) ||
      compare(a.entry.createdAt, b.entry.createdAt) ||
      compare(a.match.entryId, b.match.entryId) ||
      compare(a.match.billId, b.match.billId),
  );
  const usedEntries = new Set<string>();
  const usedDues = new Set<string>();
  const found: BillMatch[] = [];
  for (const { match } of pairs) {
    const due = `${match.billId}|${match.dueOn}`;
    if (usedEntries.has(match.entryId) || usedDues.has(due)) continue;
    usedEntries.add(match.entryId);
    usedDues.add(due);
    found.push(match);
  }
  return found;
}

/**
 * The expenses that may be suggested: live ones with the user's own share in
 * a category, that are not a refund or refunded, not a balance adjustment,
 * and tied to no bill or savings withdrawal.
 */
export function payingEntries(
  view: LedgerView,
  payeeNames: ReadonlyMap<PayeeId, string> = new Map(),
): PayingEntry[] {
  const reversed = new Set(view.ledger.map((t) => t.reversesId));
  const taken = new Set<TransactionId>(adjustmentEntries(view));
  for (const bill of view.bills) {
    for (const payment of bill.payments) {
      if (payment.transactionId != null) taken.add(payment.transactionId);
    }
  }
  for (const link of view.withdrawalLinks ?? []) taken.add(link.expenseId);
  for (const { purchaseId } of liveRefunds(view)) {
    if (purchaseId !== null) taken.add(purchaseId);
  }
  return view.ledger.flatMap((entry) => {
    if (
      entry.kind !== 'expense' ||
      entry.reversesId !== null ||
      reversed.has(entry.id) ||
      taken.has(entry.id) ||
      isRefund(view.chart, entry) ||
      categoryAmounts(view.chart, entry).length === 0
    ) {
      return [];
    }
    const took = new Map<AccountId, Money>();
    for (const { accountId, amount } of entry.postings) {
      if (view.chart.get(accountId)?.systemRole != null) continue;
      if (amount.amountMinor >= 0) continue;
      const before = took.get(accountId)?.amountMinor ?? 0;
      took.set(accountId, money(before - amount.amountMinor, amount.currency));
    }
    return [
      {
        id: entry.id,
        on: entry.occurredOn,
        createdAt: entry.createdAt,
        note: entry.note,
        payee:
          entry.payeeId === null
            ? null
            : (payeeNames.get(entry.payeeId) ?? null),
        categoryId: entry.categoryId,
        took,
      },
    ];
  });
}

/** What a bill says that matching reads, beside its schedule and marks. */
export type MatchBill = Readonly<{
  id: BillId;
  name: string;
  accountId: AccountId;
  categoryId: CategoryId | null;
}>;

/**
 * The open due dates of the named active bills that a payment can be for:
 * those reserved in the current cycle, late ones of earlier cycles among
 * them, and those close enough ahead to be paid early.
 */
export function openDueDates(
  view: LedgerView,
  bills: readonly MatchBill[],
  today: LocalDate,
): OpenDue[] {
  const cycle = cyclesOf(view, today).at(-1);
  if (cycle === undefined) return [];
  const window = billWindow(cycle, today);
  const early = addDays(today, MATCH_DAYS_EARLY + 1);
  const to = early > window.to ? early : window.to;
  const named = new Map(bills.map((bill) => [bill.id, bill]));
  return view.bills.flatMap((bill) => {
    const says = named.get(bill.id);
    if (says === undefined) return [];
    const skipped = new Set((bill.skips ?? []).map((s) => s.dueOn));
    return billDueDates(bill, { from: window.from, to })
      .filter((dueOn) => !skipped.has(dueOn) && !billDue(bill, dueOn).settled)
      .map((dueOn) => ({
        billId: bill.id,
        dueOn,
        name: says.name,
        accountId: says.accountId,
        categoryId: says.categoryId,
        // A part-paid one is matched by what is left of it.
        amount: money(
          billAmount(bill, dueOn).amountMinor -
            billPaid(bill, dueOn).amountMinor,
          bill.amount.currency,
        ),
        variable: bill.variable === true,
      }));
  });
}
