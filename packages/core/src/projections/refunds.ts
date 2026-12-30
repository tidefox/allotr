import { money, type CurrencyCode, type Money } from '@allotr/shared';
import type { Chart } from '../ledger/chart.ts';
import { reversedIds } from '../ledger/indexes.ts';
import type {
  AccountId,
  CategoryId,
  Transaction,
  TransactionId,
} from '../ledger/types.ts';
import { adjustmentEntries } from './adjustments.ts';
import type { LedgerView } from './types.ts';

// Refunds (ADR 0045, docs/domain.md "Refunds"). A refund is money back for a
// purchase: an expense entry whose category legs are negative, so it lowers
// what its category spent on its own day. Which purchase it refunds is a
// link beside the entry, like a withdrawal link. This module is the one
// place that says what a refund is and how much of a purchase can still be
// refunded.

/** The link of a refund entry to the purchase it refunds. */
export type RefundLink = Readonly<{
  refundId: TransactionId;
  purchaseId: TransactionId;
}>;

/** Whether an entry is a refund, by the shape of its postings. */
export function isRefund(
  chart: Chart,
  entry: Pick<Transaction, 'kind' | 'postings'>,
): boolean {
  if (entry.kind !== 'expense') return false;
  let legs = 0;
  for (const p of entry.postings) {
    if (chart.get(p.accountId)?.systemRole !== 'expenses') continue;
    if (p.amount.amountMinor >= 0) return false;
    legs += 1;
  }
  return legs > 0;
}

/** One category's share of a purchase or of a refund, always positive. */
export type RefundLine = Readonly<{
  categoryId: CategoryId;
  amount: Money;
}>;

/** The category legs of a purchase or refund, one per category, positive. */
export function categoryAmounts(
  chart: Chart,
  entry: Pick<Transaction, 'postings'>,
): RefundLine[] {
  const sums = new Map<CategoryId, Money>();
  for (const p of entry.postings) {
    if (chart.get(p.accountId)?.systemRole !== 'expenses') continue;
    if (p.categoryId === null) continue;
    const before = sums.get(p.categoryId)?.amountMinor ?? 0;
    sums.set(
      p.categoryId,
      money(before + Math.abs(p.amount.amountMinor), p.amount.currency),
    );
  }
  return [...sums].map(([categoryId, amount]) => ({ categoryId, amount }));
}

/** The refunds that stand (not undone), oldest first, with their purchase. */
export function liveRefunds(
  view: Pick<LedgerView, 'chart' | 'ledger' | 'refundLinks'>,
): Readonly<{ refund: Transaction; purchaseId: TransactionId | null }>[] {
  const links = new Map(
    (view.refundLinks ?? []).map((l) => [l.refundId, l.purchaseId]),
  );
  const undone = reversedIds(view.ledger);
  return view.ledger
    .filter((t) => !undone.has(t.id) && isRefund(view.chart, t))
    .map((refund) => ({ refund, purchaseId: links.get(refund.id) ?? null }))
    .sort(
      (a, b) =>
        a.refund.occurredOn.localeCompare(b.refund.occurredOn) ||
        a.refund.createdAt.localeCompare(b.refund.createdAt) ||
        a.refund.id.localeCompare(b.refund.id),
    );
}

/** Why an entry cannot be refunded. */
export type RefundRefusal =
  | 'purchase_missing'
  | 'purchase_undone'
  | 'purchase_not_expense'
  | 'purchase_adjustment'
  | 'purchase_foreign_currency';

export type Refundable = Readonly<{
  purchase: Transaction;
  currency: CurrencyCode;
  /** The user's own cost, per category. */
  cost: readonly RefundLine[];
  /** What live refunds took of it, per category; none for one untouched. */
  refunded: readonly RefundLine[];
  /** `cost − refunded` per category, never below zero; empty lines left out. */
  remaining: readonly RefundLine[];
  totals: Readonly<{ cost: Money; refunded: Money; remaining: Money }>;
}>;

const sumOf = (lines: readonly RefundLine[], currency: CurrencyCode): Money =>
  money(
    lines.reduce((sum, line) => sum + line.amount.amountMinor, 0),
    currency,
  );

/**
 * What of a purchase can still be refunded, or why none can. `except` leaves
 * one refund out, for the refund being edited.
 */
export function refundable(
  view: LedgerView,
  purchaseId: TransactionId,
  except?: TransactionId,
): Refundable | RefundRefusal {
  const purchase = view.ledger.find((t) => t.id === purchaseId);
  if (purchase === undefined) return 'purchase_missing';
  if (reversedIds(view.ledger).has(purchase.id)) return 'purchase_undone';
  if (purchase.kind !== 'expense' || isRefund(view.chart, purchase)) {
    return 'purchase_not_expense';
  }
  if (adjustmentEntries(view).has(purchase.id)) return 'purchase_adjustment';
  const cost = categoryAmounts(view.chart, purchase);
  const [first] = cost;
  if (first === undefined) return 'purchase_not_expense';
  const currency = first.amount.currency;
  // The money must have left an account that holds the price's currency: a
  // price in another currency would need a rate to give it back.
  const foreign = purchase.postings.some((p) => p.amount.currency !== currency);
  if (foreign) return 'purchase_foreign_currency';

  const taken = new Map<CategoryId, number>();
  for (const { refund, purchaseId: of } of liveRefunds(view)) {
    if (of !== purchase.id || refund.id === except) continue;
    for (const line of categoryAmounts(view.chart, refund)) {
      taken.set(
        line.categoryId,
        (taken.get(line.categoryId) ?? 0) + line.amount.amountMinor,
      );
    }
  }
  const refunded = [...taken].map(([categoryId, amount]) => ({
    categoryId,
    amount: money(amount, currency),
  }));
  const remaining = cost.flatMap((line) => {
    const left = line.amount.amountMinor - (taken.get(line.categoryId) ?? 0);
    return left > 0
      ? [{ categoryId: line.categoryId, amount: money(left, currency) }]
      : [];
  });
  const total = sumOf(cost, currency);
  const back = sumOf(refunded, currency);
  return {
    purchase,
    currency,
    cost,
    refunded,
    remaining,
    totals: {
      cost: total,
      refunded: back,
      remaining: money(
        Math.max(0, total.amountMinor - back.amountMinor),
        currency,
      ),
    },
  };
}

/**
 * Shares `amount` over the lines in proportion to them, exact to the minor
 * unit: each share is rounded down and the units left go to the largest
 * remainders, ties to the earlier line. `amount` must not be more than the
 * lines add up to, so no share passes its line. Lines that get nothing are
 * left out.
 */
export function shareRefund(
  lines: readonly RefundLine[],
  amount: Money,
): RefundLine[] {
  const whole = lines.reduce((s, l) => s + BigInt(l.amount.amountMinor), 0n);
  const total = BigInt(amount.amountMinor);
  if (whole <= 0n || total <= 0n || total > whole) {
    throw new RangeError('A refund share needs an amount within the lines.');
  }
  const parts = lines.map((line, index) => {
    const exact = BigInt(line.amount.amountMinor) * total;
    return { index, floor: exact / whole, rest: exact % whole };
  });
  let spare = total - parts.reduce((s, p) => s + p.floor, 0n);
  for (const part of [...parts].sort((a, b) =>
    a.rest === b.rest ? a.index - b.index : a.rest > b.rest ? -1 : 1,
  )) {
    if (spare <= 0n) break;
    part.floor += 1n;
    spare -= 1n;
  }
  return lines.flatMap((line, i) => {
    const share = Number(parts[i]?.floor ?? 0n);
    return share > 0
      ? [{ categoryId: line.categoryId, amount: money(share, amount.currency) }]
      : [];
  });
}

/** Whether every line fits in what is left of its category. */
export function fitsRefund(
  remaining: readonly RefundLine[],
  lines: readonly RefundLine[],
): boolean {
  const left = new Map(
    remaining.map((l) => [l.categoryId, l.amount.amountMinor]),
  );
  return lines.every((line) => {
    const rest = left.get(line.categoryId) ?? 0;
    left.set(line.categoryId, rest - line.amount.amountMinor);
    return line.amount.amountMinor <= rest;
  });
}

/** The account side of a refund: where the money came back to. */
export function refundAccount(
  chart: Chart,
  refund: Pick<Transaction, 'postings'>,
): Readonly<{ accountId: AccountId; amount: Money }> | null {
  const own = refund.postings.find(
    (p) => chart.get(p.accountId)?.systemRole === null,
  );
  return own === undefined
    ? null
    : { accountId: own.accountId, amount: own.amount };
}
