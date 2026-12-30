import {
  money,
  type CurrencyCode,
  type LocalDate,
  type Money,
} from '@allotr/shared';
import { reversedIds } from '../ledger/indexes.ts';
import type {
  CategoryId,
  Transaction,
  TransactionId,
} from '../ledger/types.ts';
import { iousOf } from './ious.ts';
import { convertSince } from './rates.ts';
import { liveRefunds, refundAccount } from './refunds.ts';
import type { Figure, LedgerView } from './types.ts';

// What an entry cost, or brought in, in the default currency (ADR 0050,
// docs/domain.md "What an entry cost"). Spending and income are converted
// once, at the rate of the day they happened; every figure that totals them
// reads the values here, so they agree about each entry. Balances and plans
// are not valued here: they take the rate of the day asked about.

export type Valuation = Readonly<{
  currency: CurrencyCode;
  /**
   * Each posting's value, in the order of `entry.postings`; null where the
   * rate it needs is missing. The category and people legs of an entry add
   * up exactly to what left or reached the user's accounts. Conversion and
   * equity legs are zero.
   */
  values(entry: Transaction): readonly (bigint | null)[];
  /** What a repayment or write-off of an IOU is worth; null without a rate. */
  settlement(settlementId: string): bigint | null;
  /** An amount that is no entry's, at the rate of `day`, such as a bill marked paid. */
  convert(amount: Money, day: LocalDate): bigint | null;
}>;

/** Half to even, as conversion rounds. Both arguments positive or zero. */
function divide(value: bigint, by: bigint): bigint {
  const quotient = value / by;
  const twice = (value % by) * 2n;
  return twice > by || (twice === by && quotient % 2n === 1n)
    ? quotient + 1n
    : quotient;
}

const abs = (a: bigint) => (a < 0n ? -a : a);

/** The part of `value`, the cost of `of`, that falls between `from` and `to` of it. */
function slice(value: bigint, of: bigint, from: bigint, to: bigint): bigint {
  const at = (amount: bigint) => {
    const part = divide(abs(value) * amount, of);
    return value < 0n ? -part : part;
  };
  return at(to) - at(from);
}

/**
 * Splits `total` in proportion to the weights, exact to the minor unit: each
 * share is rounded down and the units left go to the largest remainders, ties
 * to the earlier one. The weights add up to more than zero.
 */
export function shareOut(total: bigint, weights: readonly bigint[]): bigint[] {
  const whole = weights.reduce((sum, w) => sum + w, 0n);
  const size = abs(total);
  const parts = weights.map((weight, index) => ({
    index,
    floor: (size * weight) / whole,
    rest: (size * weight) % whole,
  }));
  let spare = size - parts.reduce((sum, p) => sum + p.floor, 0n);
  for (const part of [...parts].sort((a, b) =>
    a.rest === b.rest ? a.index - b.index : a.rest > b.rest ? -1 : 1,
  )) {
    if (spare <= 0n) break;
    part.floor += 1n;
    spare -= 1n;
  }
  return parts.map((p) => (total < 0n ? -p.floor : p.floor));
}

/** A settlement's place in what its loan's repayments add up to. */
type Settled = Readonly<{
  id: string;
  origin: TransactionId;
  from: bigint;
  to: bigint;
}>;

/** A refund's place in what its purchase's refunds add up to, per category. */
type Refunded = Readonly<{
  purchase: Transaction;
  before: ReadonlyMap<CategoryId | null, bigint>;
}>;

function build(view: LedgerView, asOf: LocalDate): Valuation {
  const currency = view.settings.defaultCurrency;
  const roleOf = (id: Transaction['postings'][number]['accountId']) =>
    view.chart.get(id)?.systemRole;
  const byId = new Map(view.ledger.map((t) => [t.id, t]));
  const reversed = reversedIds(view.ledger);

  // What has been given back against each loan, in the order it was.
  const settled = new Map<TransactionId, Settled[]>();
  const settledBy = new Map<string, Settled>();
  const byOrigin = new Map<
    TransactionId,
    {
      id: string;
      amount: number;
      on: string;
      at: string;
      txn: TransactionId;
    }[]
  >();
  for (const iou of iousOf(view).ious) {
    for (const s of iou.settlements) {
      if (reversed.has(s.transactionId)) continue;
      const list = byOrigin.get(iou.originId) ?? [];
      byOrigin.set(iou.originId, list);
      list.push({
        id: s.id,
        amount: s.amount.amountMinor,
        on: s.on,
        at: s.at,
        txn: s.transactionId,
      });
    }
  }
  for (const [origin, list] of byOrigin) {
    let done = 0n;
    for (const s of list.sort(
      (a, b) =>
        a.on.localeCompare(b.on) ||
        a.at.localeCompare(b.at) ||
        a.id.localeCompare(b.id),
    )) {
      const part = {
        id: s.id,
        origin,
        from: done,
        to: done + BigInt(s.amount),
      };
      done = part.to;
      settledBy.set(s.id, part);
      const of = settled.get(s.txn) ?? [];
      settled.set(s.txn, of);
      of.push(part);
    }
  }

  // What each live refund follows, in the order of liveRefunds.
  const refunds = new Map<TransactionId, Refunded>();
  if ((view.refundLinks?.length ?? 0) > 0) {
    const taken = new Map<TransactionId, Map<CategoryId | null, bigint>>();
    for (const { refund, purchaseId } of liveRefunds(view)) {
      const purchase = purchaseId === null ? undefined : byId.get(purchaseId);
      if (purchase === undefined) continue;
      const before =
        taken.get(purchase.id) ?? new Map<CategoryId | null, bigint>();
      refunds.set(refund.id, { purchase, before: new Map(before) });
      for (const p of refund.postings) {
        if (roleOf(p.accountId) !== 'expenses') continue;
        before.set(
          p.categoryId,
          (before.get(p.categoryId) ?? 0n) + abs(BigInt(p.amount.amountMinor)),
        );
      }
      taken.set(purchase.id, before);
    }
  }

  const convertAt = (amount: Money, day: LocalDate) => {
    const result = convertSince(view.rates, amount, currency, day, asOf);
    return result === null ? null : BigInt(result.amountMinor);
  };

  /** Each posting on its own, for entries that move money without a price. */
  const each = (t: Transaction) =>
    t.postings.map((p) => {
      const role = roleOf(p.accountId);
      return role === 'conversion' || role === 'opening'
        ? 0n
        : convertAt(p.amount, t.occurredOn);
    });

  /**
   * One price, shared by both sides. What moved in the user's accounts if
   * that is in the default currency; else the price, if the category and
   * people legs are in it, such as a price paid from a foreign account; else
   * what moved, converted.
   */
  const priced = (t: Transaction): readonly (bigint | null)[] => {
    const user: number[] = [];
    const counter: number[] = [];
    t.postings.forEach((p, i) => {
      const role = roleOf(p.accountId);
      if (role === null) user.push(i);
      else if (role !== 'conversion' && role !== 'opening') counter.push(i);
    });
    const amountOf = (i: number) =>
      BigInt(t.postings[i]?.amount.amountMinor ?? 0);
    const oneCurrency = (list: readonly number[]) =>
      new Set(list.map((i) => t.postings[i]?.amount.currency)).size === 1;
    const oneSign = (list: readonly number[]) =>
      list.every((i) => amountOf(i) >= 0n) ||
      list.every((i) => amountOf(i) <= 0n);
    const total = user.reduce((sum, i) => sum + amountOf(i), 0n);
    const price = counter.reduce((sum, i) => sum + amountOf(i), 0n);
    const paid = t.postings[user[0] ?? -1]?.amount.currency;
    if (
      paid === undefined ||
      total === 0n ||
      price === 0n ||
      !oneCurrency(user) ||
      !oneCurrency(counter) ||
      !oneSign(user) ||
      !oneSign(counter)
    ) {
      return each(t);
    }
    const stated = t.postings[counter[0] ?? -1]?.amount.currency;
    const value =
      paid !== currency && stated === currency
        ? -price
        : convertAt(money(Number(total), paid), t.occurredOn);
    if (value === null) {
      return t.postings.map((_, i) =>
        user.includes(i) || counter.includes(i) ? null : 0n,
      );
    }
    const values: bigint[] = t.postings.map(() => 0n);
    const put = (list: readonly number[], sum: bigint) => {
      const shares = shareOut(
        sum,
        list.map((i) => abs(amountOf(i))),
      );
      list.forEach((i, at) => {
        values[i] = shares[at] ?? 0n;
      });
    };
    // Each account's share first, then its postings', so that what an account
    // paid does not depend on how many postings say it.
    const byAccount = new Map<string, number[]>();
    for (const i of user) {
      const id = t.postings[i]?.accountId ?? '';
      byAccount.set(id, [...(byAccount.get(id) ?? []), i]);
    }
    const accounts = [...byAccount.values()];
    const shares = shareOut(
      value,
      accounts.map((list) =>
        list.reduce((sum, i) => sum + abs(amountOf(i)), 0n),
      ),
    );
    accounts.forEach((list, at) => {
      // A posting of nothing, such as one paid wholly from savings, is worth
      // nothing and has no share to divide.
      if (list.some((i) => amountOf(i) !== 0n)) put(list, shares[at] ?? 0n);
    });
    put(counter, -value);
    return values;
  };

  const known = new Map<Transaction, readonly (bigint | null)[]>();

  /** The cost of the loan a settlement gives back, and how much was lent. */
  const loan = (origin: TransactionId) => {
    const entry = byId.get(origin);
    if (entry === undefined) return null;
    const own = valuesOf(entry);
    let value = 0n;
    let amount = 0n;
    for (const [i, p] of entry.postings.entries()) {
      const role = roleOf(p.accountId);
      if (role !== 'receivables' && role !== 'payables') continue;
      const each = own[i];
      if (each === null || each === undefined) return null;
      value += abs(each);
      amount += abs(BigInt(p.amount.amountMinor));
    }
    return amount === 0n ? null : { value, amount };
  };

  const settlementValue = (s: Settled): bigint | null => {
    const of = loan(s.origin);
    return of === null ? null : slice(of.value, of.amount, s.from, s.to);
  };

  /** A repayment or write-off is worth its share of what the loan cost. */
  const repaid = (
    t: Transaction,
    parts: readonly Settled[],
  ): readonly (bigint | null)[] => {
    let value = 0n;
    for (const part of parts) {
      const worth = settlementValue(part);
      if (worth === null) return priced(t);
      value += worth;
    }
    const lines: number[] = [];
    const user: number[] = [];
    const expense: number[] = [];
    t.postings.forEach((p, i) => {
      const role = roleOf(p.accountId);
      if (role === 'receivables' || role === 'payables') lines.push(i);
      else if (role === 'expenses') expense.push(i);
      else if (role === null) user.push(i);
    });
    const first = t.postings[lines[0] ?? -1];
    if (first === undefined) return priced(t);
    const signed = first.amount.amountMinor < 0 ? -value : value;
    const values: bigint[] = t.postings.map(() => 0n);
    const put = (list: readonly number[], sum: bigint) => {
      if (list.length === 0) return;
      const shares = shareOut(
        sum,
        list.map((i) => abs(BigInt(t.postings[i]?.amount.amountMinor ?? 0))),
      );
      list.forEach((i, at) => {
        values[i] = shares[at] ?? 0n;
      });
    };
    put(lines, signed);
    put(user.length > 0 ? user : expense, -signed);
    return values;
  };

  /**
   * A refund takes back its share of what the purchase cost. One into an
   * account in the default currency is what arrived, like any entry paid in
   * it.
   */
  const returned = (
    t: Transaction,
    { purchase, before }: Refunded,
  ): readonly (bigint | null)[] => {
    if (refundAccount(view.chart, t)?.amount.currency === currency) {
      return priced(t);
    }
    const cost = valuesOf(purchase);
    const bought = new Map<
      CategoryId | null,
      { value: bigint; amount: bigint }
    >();
    for (const [i, p] of purchase.postings.entries()) {
      if (roleOf(p.accountId) !== 'expenses') continue;
      const value = cost[i];
      if (value === null || value === undefined) {
        return t.postings.map((q) =>
          roleOf(q.accountId) === 'conversion' ? 0n : null,
        );
      }
      const line = bought.get(p.categoryId) ?? { value: 0n, amount: 0n };
      line.value += value;
      line.amount += BigInt(p.amount.amountMinor);
      bought.set(p.categoryId, line);
    }
    const running = new Map(before);
    const values: bigint[] = t.postings.map(() => 0n);
    let total = 0n;
    const user: number[] = [];
    for (const [i, p] of t.postings.entries()) {
      const role = roleOf(p.accountId);
      if (role === null) user.push(i);
      if (role !== 'expenses') continue;
      const line = bought.get(p.categoryId);
      if (line === undefined || line.amount <= 0n) return priced(t);
      const from = running.get(p.categoryId) ?? 0n;
      const to = from + abs(BigInt(p.amount.amountMinor));
      running.set(p.categoryId, to);
      const part = slice(line.value, line.amount, from, to);
      values[i] = -part;
      total += part;
    }
    const [own] = user;
    if (own === undefined || user.length > 1) return priced(t);
    values[own] = total;
    return values;
  };

  function compute(t: Transaction): readonly (bigint | null)[] {
    // An undo is worth exactly what it undoes, so the two cancel.
    const original = t.reversesId === null ? undefined : byId.get(t.reversesId);
    if (original?.postings.length === t.postings.length) {
      return valuesOf(original).map((v) => (v === null ? null : -v));
    }
    const parts = settled.get(t.id);
    if (parts !== undefined) return repaid(t, parts);
    const refunded = refunds.get(t.id);
    if (refunded !== undefined) return returned(t, refunded);
    return priced(t);
  }

  // By entry object, not ID: a caller may value a changed copy of an entry.
  function valuesOf(t: Transaction): readonly (bigint | null)[] {
    let found = known.get(t);
    if (found === undefined) {
      found = compute(t);
      known.set(t, found);
    }
    return found;
  }

  return {
    currency,
    values: valuesOf,
    settlement: (id) => {
      const part = settledBy.get(id);
      return part === undefined ? null : settlementValue(part);
    },
    convert: convertAt,
  };
}

type Memo = Readonly<{
  length: number;
  asOf: LocalDate;
  view: Pick<LedgerView, 'chart' | 'rates' | 'ious' | 'refundLinks'>;
  currency: CurrencyCode;
  value: Valuation;
}>;
const memo = new WeakMap<readonly Transaction[], Memo>();

/**
 * The values of the view's entries as seen on `asOf`, the day asked about.
 * Remembered per ledger, so the figures of one request value each entry
 * once. Pass the whole ledger: a refund or a repayment is valued from the
 * entry it gives back, so leave entries out after valuing, not before.
 */
export function valuationOf(view: LedgerView, asOf: LocalDate): Valuation {
  const currency = view.settings.defaultCurrency;
  const known = memo.get(view.ledger);
  if (
    known?.length === view.ledger.length &&
    known.asOf === asOf &&
    known.currency === currency &&
    known.view.chart === view.chart &&
    known.view.rates === view.rates &&
    known.view.ious === view.ious &&
    known.view.refundLinks === view.refundLinks
  ) {
    return known.value;
  }
  const value = build(view, asOf);
  memo.set(view.ledger, {
    length: view.ledger.length,
    asOf,
    currency,
    view,
    value,
  });
  return value;
}

// ---------------------------------------------------------------------------
// Adding values up

/**
 * A running total of values. What had no rate is kept in its own currency,
 * so only what does not cancel out is reported as missing.
 */
export type Valued = {
  value: bigint;
  unvalued: Map<CurrencyCode, bigint>;
};

export const valued = (): Valued => ({ value: 0n, unvalued: new Map() });

/** Adds `value`, the worth of `amount`; both with the same sign. */
export function count(
  total: Valued,
  value: bigint | null,
  currency: CurrencyCode,
  amount: bigint,
): void {
  if (value === null) {
    total.unvalued.set(currency, (total.unvalued.get(currency) ?? 0n) + amount);
  } else {
    total.value += value;
  }
}

export function merge(into: Valued, from: Valued): void {
  into.value += from.value;
  for (const [currency, amount] of from.unvalued) {
    count(into, null, currency, amount);
  }
}

export function sumValued(totals: Iterable<Valued>): Valued {
  const sum = valued();
  for (const total of totals) merge(sum, total);
  return sum;
}

export function figureOf(total: Valued, currency: CurrencyCode): Figure {
  return {
    amount: money(Number(total.value), currency),
    missingRates: [...total.unvalued]
      .filter(([, amount]) => amount !== 0n)
      .map(([code]) => code)
      .sort((a, b) => a.localeCompare(b)),
  };
}
