import { money, type LocalDate, type Money } from '@allotr/shared';
import type { Bill, BillPayment } from './types.ts';

// Where each due date of a bill stands against what was paid toward it
// (docs/domain.md "Bill parts", ADR 0051). A due date is open, part-paid or
// settled. A mark with no stated part settles it with the whole entry; parts
// settle it once they reach what it amounts to.

export type BillDueState = Readonly<{
  /**
   * What the due date amounts to: what its payments took once settled, else
   * what the parts have to reach. In the bill's currency.
   */
  amount: Money;
  /** Settled by everything recorded, whatever the date of a payment. */
  settled: boolean;
  /** What the parts have to reach; a whole mark needs no amount. */
  target: Money;
  payments: readonly BillPayment[];
}>;

const isWhole = (payment: BillPayment) =>
  payment.part === null || payment.part === undefined;

// What the payments put toward the due date, in the bill's currency.
function sum(bill: Bill, payments: readonly BillPayment[]): number {
  return payments.reduce(
    (total, { paid }) =>
      paid?.currency === bill.amount.currency
        ? total + paid.amountMinor
        : total,
    0,
  );
}

type Dues = Readonly<{
  byDue: ReadonlyMap<LocalDate, BillDueState>;
  /**
   * The settled due dates that took an amount, earliest first, which a
   * variable bill's later ones follow.
   */
  taken: readonly Readonly<{ dueOn: LocalDate; amount: Money }>[];
}>;

// A chart asks once a day and due date, so a bill's answers are kept with it.
const memo = new WeakMap<Bill, Dues>();

function duesOf(bill: Bill): Dues {
  const known = memo.get(bill);
  if (known !== undefined) return known;
  const rows = new Map<LocalDate, BillPayment[]>();
  for (const payment of bill.payments) {
    const found = rows.get(payment.dueOn);
    if (found === undefined) rows.set(payment.dueOn, [payment]);
    else found.push(payment);
  }
  const byDue = new Map<LocalDate, BillDueState>();
  const taken: { dueOn: LocalDate; amount: Money }[] = [];
  for (const dueOn of [...rows.keys()].sort()) {
    const payments = rows.get(dueOn) ?? [];
    const estimate =
      bill.variable === true
        ? (taken.at(-1)?.amount ?? bill.amount)
        : bill.amount;
    const noted = payments.reduce<number>(
      (most, { due }) =>
        due?.currency === bill.amount.currency
          ? Math.max(most, due.amountMinor)
          : most,
      0,
    );
    const target = noted > 0 ? money(noted, bill.amount.currency) : estimate;
    const paid = sum(bill, payments);
    const settled = payments.some(isWhole) || paid >= target.amountMinor;
    const amount = !settled
      ? target
      : paid > 0
        ? money(paid, bill.amount.currency)
        : estimate;
    byDue.set(dueOn, { amount, settled, target, payments });
    if (settled && paid > 0) taken.push({ dueOn, amount });
  }
  const dues = { byDue, taken };
  memo.set(bill, dues);
  return dues;
}

/** Where a due date stands, paid toward or not. */
export function billDue(bill: Bill, dueOn: LocalDate): BillDueState {
  const dues = duesOf(bill);
  const own = dues.byDue.get(dueOn);
  if (own !== undefined) return own;
  let amount = bill.amount;
  if (bill.variable === true) {
    for (const earlier of dues.taken) {
      if (earlier.dueOn >= dueOn) break;
      amount = earlier.amount;
    }
  }
  return { amount, settled: false, target: amount, payments: [] };
}

/**
 * What a due date amounts to. A variable bill follows the latest earlier due
 * date that was settled; a settled one shows what its payments took.
 */
export function billAmount(bill: Bill, dueOn: LocalDate): Money {
  return billDue(bill, dueOn).amount;
}

/** What was paid toward a due date by the end of `date`, or ever. */
export function billPaid(
  bill: Bill,
  dueOn: LocalDate,
  date?: LocalDate,
): Money {
  const { payments } = billDue(bill, dueOn);
  return money(
    sum(
      bill,
      date === undefined ? payments : payments.filter((p) => p.paidOn <= date),
    ),
    bill.amount.currency,
  );
}

/** Whether payments settled a due date by the end of `date`. */
export function isPaid(bill: Bill, dueOn: LocalDate, date: LocalDate): boolean {
  const { payments, target } = billDue(bill, dueOn);
  const by = payments.filter((p) => p.paidOn <= date);
  return by.some(isWhole) || sum(bill, by) >= target.amountMinor;
}

/**
 * What is still to pay of a due date at the end of `date`: nothing once it is
 * paid, else what it amounts to less the parts paid by then. Skips are not
 * looked at here.
 */
export function billLeft(bill: Bill, dueOn: LocalDate, date: LocalDate): Money {
  if (isPaid(bill, dueOn, date)) return money(0, bill.amount.currency);
  const { amount } = billDue(bill, dueOn);
  return money(
    amount.amountMinor - billPaid(bill, dueOn, date).amountMinor,
    amount.currency,
  );
}
