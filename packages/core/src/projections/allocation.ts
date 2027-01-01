import {
  addDays,
  money,
  type CurrencyCode,
  type LocalDate,
  type Money,
} from '@allotr/shared';
import { budgetView } from './withdrawal-links.ts';
import { adjustmentEntries } from './adjustments.ts';
import { accountBalances } from '../ledger/balances.ts';
import { cycleOn, cycleSpan, cyclesOf, type CycleSpan } from './cycles.ts';
import {
  add,
  adjustedSums,
  availableSums,
  billPaymentEntries,
  minus,
  onBudgetSums,
  owedSums,
  spentSums,
  toFigure,
  type Sums,
} from './daily.ts';
import { cycleSnapshot, cycleValues } from './snapshot.ts';
import { count, figureOf, merge, sumValued, valued } from './valuation.ts';
import { groupsOn } from './pools.ts';
import { basisPointShares } from './shares.ts';
import type { Cycle, LedgerView } from './types.ts';

// How the open cycle's on-budget money divides (docs/domain.md "Cycle
// allocation", docs/ui.md §8). Paid bills, spending and the paycheck are what
// each entry cost or brought in (ADR 0050); what is held or moved is summed
// per currency and converted once at today's rate. `start` is the sum of the
// parts so they always add up exactly, and how rates moved since an entry
// lands in `carried`.

export type CycleAllocation = Readonly<{
  /**
   * What the open cycle had to work with: on-budget money at the end of the
   * day before it opened (accounts opened during it counted from the start),
   * plus the income recorded since. Always exactly the sum of the parts.
   */
  start: Money;
  /**
   * The income recorded since the cycle opened, whichever category and
   * account it landed in, converted to the default currency. Not clamped:
   * a refund-only cycle can make it negative.
   */
  paycheck: Money;
  /**
   * What the cycle opened with: `start − paycheck`, so the two always add
   * up to `start` exactly (conversion rounding and rate changes land here). May be
   * negative, when the accounts were overdrawn at the cycle's start.
   */
  carried: Money;
  /** Linked bill payments this cycle, less their undos. */
  paidBills: Money;
  /**
   * Money that went into savings this cycle: transfers from on-budget
   * accounts into off-budget (savings pool) accounts, income paid straight
   * into one, and the balance of accounts moved into a savings pool, less
   * `savingsSpent`. Negative when more came back than went.
   */
  savings: Money;
  /**
   * What purchases paid from savings used up of the money that went in this
   * cycle. Never more than went in: the rest came from savings of earlier
   * cycles, which this cycle never had. Left out when it is nothing.
   */
  savingsSpent?: Money;
  /** Spending this cycle other than linked bill payments, less undos. */
  spent: Money;
  /** Unpaid bills reserved, now. */
  reserved: Money;
  /** What the user owes people, now. Left out when it is nothing. */
  owed?: Money;
  /** On-budget money less `reserved` and `owed`, now: the `available` figure. */
  free: Money;
  /**
   * What balance adjustments took from on-budget accounts this cycle;
   * negative when they added money. Left out when there are none.
   */
  adjustments?: Money;
  /**
   * What `start` is left with after the others: money lent, conversions and
   * anything else that changed the on-budget total. Zero when everything is explained; may be negative.
   */
  other: Money;
  /**
   * Each part's share of `start` in basis points (10 000 is all of it): 0
   * for a part that is not positive, and for every part when `start` is not
   * positive. Largest-remainder rounding, so the shares add up to 10 000
   * whenever no part is negative.
   */
  shareBp: AllocationShares;
  /** Currencies without a rate to the default one, left out. */
  missingRates: readonly CurrencyCode[];
}>;

export type AllocationShares = Readonly<
  Record<
    'paidBills' | 'savings' | 'spent' | 'reserved' | 'free' | 'other',
    number
  > & { owed?: number; adjustments?: number; savingsSpent?: number }
>;

/**
 * Money moved into savings during `cycle` up to `today`, per currency: for
 * each day, what on-budget accounts gave to transfers that reach an
 * off-budget account (entries touching Expenses or Income are spending or
 * income, not savings), plus the income that landed in an off-budget account
 * (the cycle's start counts it, so it has to be somewhere) and the balance of
 * accounts that joined a savings pool, less that of accounts that left one.
 * `spent` is what purchases took from off-budget accounts on those days, less
 * undos and refunds, without what people owe back of it.
 */
function movedToSavings(
  view: LedgerView,
  cycle: Cycle,
  span: CycleSpan,
  today: LocalDate,
): { moved: Sums; spent: Sums } {
  const moved: Sums = new Map();
  const spent: Sums = new Map();
  const balances = new Map(accountBalances(view.ledger.filter(span.before)));
  const byDay = new Map<LocalDate, (typeof view.ledger)[number][]>();
  for (const t of view.ledger) {
    if (!span.has(t)) continue;
    byDay.set(t.occurredOn, [...(byDay.get(t.occurredOn) ?? []), t]);
  }
  const adjustments = adjustmentEntries(view);
  let before = groupsOn(view, addDays(cycle.openedOn, -1));
  for (let date = cycle.openedOn; date <= today; date = addDays(date, 1)) {
    const groups = groupsOn(view, date);
    for (const [id, group] of groups) {
      const was = before.get(id);
      const held = balances.get(id);
      if (held === undefined || was === group) continue;
      const amount = BigInt(held.amountMinor);
      if (group === 'off') add(moved, held.currency, amount);
      else add(moved, held.currency, -amount);
    }
    for (const t of byDay.get(date) ?? []) {
      let toSavings = false;
      let plain = true;
      let isIncome = false;
      let isSpending = false;
      const lent: Sums = new Map();
      const offSide: Sums = new Map();
      const onSide: Sums = new Map();
      for (const p of t.postings) {
        const role = view.chart.get(p.accountId)?.systemRole;
        if (role === 'expenses' || role === 'income') plain = false;
        if (role === 'income') isIncome = true;
        if (role === 'expenses') isSpending = true;
        if (role === 'receivables') {
          add(lent, p.amount.currency, BigInt(p.amount.amountMinor));
        }
        const group = groups.get(p.accountId);
        if (group === 'off') {
          toSavings = true;
          add(offSide, p.amount.currency, BigInt(p.amount.amountMinor));
        }
        if (group === 'on') {
          add(onSide, p.amount.currency, -BigInt(p.amount.amountMinor));
        }
      }
      if (toSavings && plain) {
        for (const [currency, amount] of onSide) add(moved, currency, amount);
      }
      if (isIncome && !adjustments.has(t.id)) {
        for (const [currency, amount] of offSide) add(moved, currency, amount);
      }
      if (isSpending && !adjustments.has(t.id)) {
        for (const [currency, amount] of offSide) {
          // A loan is taken off what on-budget accounts paid, if they did.
          const loan = onSide.has(currency) ? 0n : (lent.get(currency) ?? 0n);
          add(spent, currency, -amount - loan);
        }
      }
      for (const p of t.postings) {
        const held = balances.get(p.accountId);
        balances.set(
          p.accountId,
          money(
            (held?.amountMinor ?? 0) + p.amount.amountMinor,
            p.amount.currency,
          ),
        );
      }
    }
    before = groups;
  }
  return { moved, spent };
}

/**
 * The unpaid reserve split into bills and what the user owes people
 * (ADR 0024). `bills` is `reserved − ious`, so the two always add up to the
 * `reserved` figure of the daily numbers.
 */
export function reservedParts(
  input: LedgerView,
  today: LocalDate,
): Readonly<{
  bills: Money;
  ious: Money;
  missingRates: readonly CurrencyCode[];
}> {
  const view = budgetView(input);
  const cycles = cyclesOf(view, today);
  const onBudget = toFigure(view, onBudgetSums(view, today), today);
  const free = toFigure(view, availableSums(view, cycles, today), today);
  const ious = toFigure(view, owedSums(view, today), today);
  const reserved = onBudget.amount.amountMinor - free.amount.amountMinor;
  return {
    bills: money(
      reserved - ious.amount.amountMinor,
      view.settings.defaultCurrency,
    ),
    ious: ious.amount,
    missingRates: [
      ...new Set([
        ...onBudget.missingRates,
        ...free.missingRates,
        ...ious.missingRates,
      ]),
    ].sort(),
  };
}

/** The allocation of the cycle holding `today`. */
export function cycleAllocation(
  input: LedgerView,
  today: LocalDate,
): CycleAllocation {
  const view = budgetView(input);
  const cycles = cyclesOf(view, today);
  const cycle = cycleOn(cycles, today);

  const startNative: Sums = new Map();
  const snapshot = cycleSnapshot(view, cycle, today, cycles);
  for (const [currency, amount] of snapshot.opening.on) {
    add(startNative, currency, BigInt(amount.amountMinor));
  }
  for (const { amount } of snapshot.income) {
    add(startNative, amount.currency, BigInt(amount.amountMinor));
  }
  const income = sumValued(
    cycleValues(view, cycle, today, cycles).income.map((t) => t.total),
  );

  const onBudget = onBudgetSums(view, today);
  const free = availableSums(view, cycles, today);
  const reserved: Sums = new Map(onBudget);
  for (const [currency, amount] of free) add(reserved, currency, -amount);

  const span = cycleSpan(view.ledger, cycles, cycle, today);
  const {
    spent: all,
    kept: spent,
    returned,
    value,
  } = spentSums(
    view,
    cycle.openedOn,
    today,
    billPaymentEntries(view),
    span.has,
  );
  // Refunds that are not the taking back of the day's spending are money in,
  // as income is.
  for (const [currency, amount] of returned) {
    add(startNative, currency, amount);
  }
  merge(income, value.returned);
  const paid: Sums = new Map(all);
  for (const [currency, amount] of spent) add(paid, currency, -amount);

  // Whatever the other parts do not explain is `other`, so the parts add up
  // per currency by construction.
  const { moved: savings, spent: fromSavings } = movedToSavings(
    view,
    cycle,
    span,
    today,
  );
  const adjusted = adjustedSums(view, cycle.openedOn, today, span.has);
  const other: Sums = new Map(startNative);
  for (const parts of [paid, savings, spent, reserved, free, adjusted]) {
    for (const [currency, amount] of parts) add(other, currency, -amount);
  }

  const currency = view.settings.defaultCurrency;
  // What was paid as bills: everything spent less what is not a bill.
  const paidValue = valued();
  merge(paidValue, value.spent);
  paidValue.value -= value.kept.value;
  for (const [code, amount] of value.kept.unvalued) {
    count(paidValue, null, code, -amount);
  }

  const held = toFigure(view, reserved, today);
  const owed = toFigure(view, owedSums(view, today), today);
  const wentIn = toFigure(view, savings, today);
  const usedUp = toFigure(view, fromSavings, today);
  const savingsSpent = money(
    Math.max(0, Math.min(wentIn.amount.amountMinor, usedUp.amount.amountMinor)),
    currency,
  );
  const figures = {
    paidBills: figureOf(paidValue, currency),
    savings: { ...wentIn, amount: minus(wentIn.amount, savingsSpent) },
    savingsSpent: { ...usedUp, amount: savingsSpent },
    spent: figureOf(value.kept, currency),
    reserved: {
      // Less `owed` once converted, so the two add up to the whole reserve.
      ...held,
      amount: minus(held.amount, owed.amount),
    },
    owed,
    free: toFigure(view, free, today),
    other: toFigure(view, other, today),
    adjustments: toFigure(view, adjusted, today),
  };
  const total = Object.values(figures).reduce(
    (sum, figure) => sum + figure.amount.amountMinor,
    0,
  );
  const paycheck = figureOf(income, currency);
  const hasOwed = figures.owed.amount.amountMinor !== 0;
  const hasSavingsSpent = savingsSpent.amountMinor !== 0;
  const hasAdjustments = figures.adjustments.amount.amountMinor !== 0;
  const [
    sPaid,
    sSavings,
    sSpent,
    sReserved,
    sOwed,
    sFree,
    sOther,
    sAdjusted,
    sSavingsSpent,
  ] = basisPointShares(
    [
      figures.paidBills.amount.amountMinor,
      figures.savings.amount.amountMinor,
      figures.spent.amount.amountMinor,
      figures.reserved.amount.amountMinor,
      figures.owed.amount.amountMinor,
      figures.free.amount.amountMinor,
      figures.other.amount.amountMinor,
      figures.adjustments.amount.amountMinor,
      figures.savingsSpent.amount.amountMinor,
    ],
    total,
  );
  return {
    start: money(total, view.settings.defaultCurrency),
    paycheck: paycheck.amount,
    carried: money(
      total - paycheck.amount.amountMinor,
      view.settings.defaultCurrency,
    ),
    paidBills: figures.paidBills.amount,
    savings: figures.savings.amount,
    ...(hasSavingsSpent ? { savingsSpent } : {}),
    spent: figures.spent.amount,
    reserved: figures.reserved.amount,
    ...(hasOwed ? { owed: figures.owed.amount } : {}),
    free: figures.free.amount,
    other: figures.other.amount,
    ...(hasAdjustments ? { adjustments: figures.adjustments.amount } : {}),
    shareBp: {
      paidBills: sPaid ?? 0,
      savings: sSavings ?? 0,
      ...(hasSavingsSpent ? { savingsSpent: sSavingsSpent ?? 0 } : {}),
      spent: sSpent ?? 0,
      reserved: sReserved ?? 0,
      ...(hasOwed ? { owed: sOwed ?? 0 } : {}),
      free: sFree ?? 0,
      other: sOther ?? 0,
      ...(hasAdjustments ? { adjustments: sAdjusted ?? 0 } : {}),
    },
    missingRates: [
      ...new Set(
        [...Object.values(figures), paycheck].flatMap((f) => f.missingRates),
      ),
    ].sort(),
  };
}
