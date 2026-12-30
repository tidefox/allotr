import { reversedIds } from '../ledger/indexes.ts';
import { budgetView } from './withdrawal-links.ts';
import {
  addDays,
  money,
  type CurrencyCode,
  type LocalDate,
  type Money,
} from '@allotr/shared';
import { accountBalances } from '../ledger/balances.ts';
import type {
  AccountId,
  CategoryId,
  Transaction,
  TransactionId,
} from '../ledger/types.ts';
import { budgetStatus } from './budget-status.ts';
import { adjustmentsBetween } from './category-summary.ts';
import { liveRefunds, refundAccount } from './refunds.ts';
import {
  countedSpendLines,
  type BudgetId,
  type CountedSpend,
  type TagId,
} from './budgets.ts';
import {
  billWindow,
  cycleOn,
  cycleSpan,
  cyclesOf,
  type CycleSpan,
} from './cycles.ts';
import {
  billPaymentEntries,
  dailyFiguresOn,
  paceExclusions,
  policiesOf,
  toFigure,
} from './daily.ts';
import { billAmount } from './policies.ts';
import { groupsOn } from './pools.ts';
import { cycleValues } from './snapshot.ts';
import { totalOn } from './rates.ts';
import {
  count,
  figureOf,
  valuationOf,
  valued,
  type Valuation,
  type Valued,
} from './valuation.ts';
import type { Cycle, Figure, LedgerView } from './types.ts';

// The payday plan, the emergency fund, net worth and the weekly review
// (ADR 0021, docs/domain.md "Payday plan and insights"). All are computed from
// the ledger and settings when read.

/** What the user sets aside first at payday. */
export type PayYourselfFirst =
  | Readonly<{ kind: 'fixed'; amount: Money }>
  /** Hundredths of a percent of the paycheck: 1000 is 10%. */
  | Readonly<{ kind: 'percent'; basisPoints: number }>;

/**
 * The savings line for a paycheck: a fixed amount, never more than the
 * paycheck, or a share of it rounded down so the plan never promises more
 * than there is.
 */
export function savingsLine(
  rule: PayYourselfFirst | null | undefined,
  income: Money,
): Money {
  if (rule === null || rule === undefined) return money(0, income.currency);
  if (rule.kind === 'fixed') {
    const amount = Math.min(rule.amount.amountMinor, income.amountMinor);
    return rule.amount.currency === income.currency
      ? money(Math.max(0, amount), income.currency)
      : money(0, income.currency);
  }
  const share =
    (BigInt(Math.max(0, income.amountMinor)) * BigInt(rule.basisPoints)) /
    10_000n;
  return money(Number(share), income.currency);
}

/** Cycles' worth of history the averages look at. */
const HISTORY_CYCLES = 3;

type Average = Readonly<{
  /** Per category, in the default currency, over the cycles counted. */
  byCategory: ReadonlyMap<CategoryId | null, bigint>;
  total: bigint;
  cycles: number;
  missingRates: readonly CurrencyCode[];
}>;

// Average spending per cycle over the last closed cycles (up to three), each
// entry at what it cost. A cycle with no spending still counts, so a quiet
// month lowers the average.
function averageSpending(
  view: LedgerView,
  today: LocalDate,
  /** Entries left out, whole: they are still part of the cycles' cuts. */
  excluded: ReadonlySet<TransactionId> = new Set(),
): Average {
  const cycles = cyclesOf(view, today);
  const closed = cycles
    .filter((c) => c.closedOn !== null)
    .slice(-HISTORY_CYCLES);
  const currency = view.settings.defaultCurrency;
  const sums = new Map<CategoryId | null, bigint>();
  const missing = new Set<CurrencyCode>();
  for (const cycle of closed) {
    for (const { categoryId, total } of cycleValues(
      view,
      cycle,
      today,
      cycles,
      excluded,
    ).spending) {
      const figure = figureOf(total, currency);
      for (const c of figure.missingRates) missing.add(c);
      sums.set(
        categoryId,
        (sums.get(categoryId) ?? 0n) + BigInt(figure.amount.amountMinor),
      );
    }
  }
  const n = BigInt(Math.max(1, closed.length));
  const byCategory = new Map(
    // A category refunded more than it spent over the history plans nothing.
    [...sums].map(
      ([category, sum]) => [category, sum > 0n ? sum / n : 0n] as const,
    ),
  );
  return {
    byCategory,
    total: [...byCategory.values()].reduce((a, b) => a + b, 0n),
    cycles: closed.length,
    missingRates: [...missing].sort(),
  };
}

// Linked bill payments, as the budgets leave them out, and the refunds of
// those purchases: without its purchase a refund would take from other
// spending.
function billSpending(view: LedgerView): Set<TransactionId> {
  const excluded = billPaymentEntries(view);
  for (const { refund, purchaseId } of liveRefunds(view)) {
    if (purchaseId !== null && excluded.has(purchaseId))
      excluded.add(refund.id);
  }
  return excluded;
}

/** Whether the entry took exactly `amount` from the user's accounts. */
function took(view: LedgerView, entry: Transaction, amount: Money): boolean {
  let moved = 0;
  for (const p of entry.postings) {
    if (view.chart.get(p.accountId)?.systemRole !== null) continue;
    if (p.amount.currency !== amount.currency) return false;
    moved -= p.amount.amountMinor;
  }
  return moved === amount.amountMinor;
}

/** What the entry cost (ADR 0050); null without a rate. */
function costOf(
  view: LedgerView,
  entry: Transaction,
  valuation: Valuation,
): bigint | null {
  let cost = 0n;
  for (const [i, value] of valuation.values(entry).entries()) {
    const posting = entry.postings[i];
    if (posting === undefined) continue;
    if (view.chart.get(posting.accountId)?.systemRole !== null) continue;
    if (value === null) return null;
    cost -= value;
  }
  return cost;
}

/**
 * What the cycle's bills take from it: what is still reserved, as the daily
 * number reserves it, plus every due date paid since the cycle opened. So
 * each due date counts once, in the cycle that gave its money: a skipped one
 * and one paid before the cycle opened count nothing here. A payment linked
 * to an entry that took nothing from the counted accounts came out of
 * savings, not the paycheck. The reserve is a plan, at today's rate; what
 * was paid is spending, at the rate of the day it was paid (ADR 0050).
 */
function billsTake(
  view: LedgerView,
  cycle: Cycle,
  span: CycleSpan,
  today: LocalDate,
): Figure {
  const reserved = toFigure(
    view,
    policiesOf(view).bills.reserved(
      view.bills,
      billWindow(cycle, today),
      today,
    ),
    today,
  );
  const valuation = valuationOf(view, today);
  const paid = valued();
  const entries = new Map(view.ledger.map((t) => [t.id, t]));
  // An entry that paid parts counts once, at all it cost: its lines add up
  // to it, and what a deleted bill leaves of it was still paid as a bill.
  const counted = new Set<TransactionId>();
  for (const bill of view.bills) {
    for (const payment of bill.payments) {
      if (payment.paidOn > today) continue;
      const entry =
        payment.transactionId == null
          ? undefined
          : entries.get(payment.transactionId);
      if (entry === undefined) {
        // Marked paid without an entry: only the day says which cycle.
        if (payment.paidOn < cycle.openedOn) continue;
      } else {
        if (!span.has(entry)) continue;
        const groups = groupsOn(view, entry.occurredOn);
        const fromBudget = entry.postings.some(
          (p) => groups.get(p.accountId) === 'on' && p.amount.amountMinor < 0,
        );
        if (!fromBudget || counted.has(entry.id)) continue;
        counted.add(entry.id);
        if (payment.part != null) {
          const cost = costOf(view, entry, valuation);
          count(
            paid,
            cost,
            payment.part.currency,
            BigInt(payment.part.amountMinor),
          );
          continue;
        }
      }
      const amount =
        payment.paid?.currency === bill.amount.currency
          ? payment.paid
          : billAmount(bill, payment.dueOn);
      count(
        paid,
        entry !== undefined && took(view, entry, amount)
          ? costOf(view, entry, valuation)
          : valuation.convert(amount, entry?.occurredOn ?? payment.paidOn),
        amount.currency,
        BigInt(amount.amountMinor),
      );
    }
  }
  const spent = figureOf(paid, view.settings.defaultCurrency);
  return {
    amount: money(
      reserved.amount.amountMinor + spent.amount.amountMinor,
      view.settings.defaultCurrency,
    ),
    missingRates: [
      ...new Set([...reserved.missingRates, ...spent.missingRates]),
    ].sort(),
  };
}

/** One line of the payday sheet. */
export type PlanLine = Readonly<{
  /** The budget it changes, or null when it would plan a new one. */
  budgetId: BudgetId | null;
  categoryId: CategoryId | null;
  tagId: TagId | null;
  /** What the budget plans this period; zero for a new line. */
  current: Money;
  /** Average spending in the category over past cycles. */
  suggested: Money;
  /** What the sheet fills in: the plan so far, else the suggestion. */
  prefill: Money;
}>;

export type PaydayPlan = Readonly<{
  today: LocalDate;
  /** Paychecks that opened or joined the current cycle. */
  income: Money;
  /** The savings line, first in the plan; zero when none is set. */
  savings: Money;
  /** What this cycle's bills take: paid since it opened, and still reserved. */
  bills: Money;
  /**
   * The rest of the paycheck after savings and bills; below zero when they
   * are more than the paycheck.
   */
  toPlan: Money;
  lines: readonly PlanLine[];
  /** Past cycles the suggestions average over; zero means none yet. */
  historyCycles: number;
  missingRates: readonly CurrencyCode[];
}>;

/**
 * The payday sheet: the savings line first (pay yourself first), then the
 * budgets prefilled with this period's plan, and a suggestion for every
 * category without a budget that has been spending, so one tap confirms it.
 * Bills take their part before the budgets, so what linked bill payments
 * spent suggests nothing.
 */
export function paydayPlan(view: LedgerView, today: LocalDate): PaydayPlan {
  const currency = view.settings.defaultCurrency;
  const cycles = cyclesOf(view, today);
  const cycle = cycles.at(-1);
  const span =
    cycle === undefined
      ? undefined
      : cycleSpan(view.ledger, cycles, cycle, today);
  const m = (amount: bigint) => money(Number(amount), currency);
  const paychecks = new Set(view.paycheckCategories);
  const reversed = reversedIds(view.ledger);
  const valuation = valuationOf(view, today);
  const paid: Valued = valued();
  for (const t of view.ledger) {
    if (t.kind !== 'income' || reversed.has(t.id) || span?.has(t) !== true) {
      continue;
    }
    const values = valuation.values(t);
    for (const [i, p] of t.postings.entries()) {
      if (p.categoryId === null || !paychecks.has(p.categoryId)) continue;
      const worth = values[i];
      count(
        paid,
        worth === null || worth === undefined ? null : -worth,
        p.amount.currency,
        BigInt(-p.amount.amountMinor),
      );
    }
  }
  const income = figureOf(paid, currency);
  const savings = savingsLine(view.settings.payYourselfFirst, income.amount);
  const budget = budgetView(view);
  const bills =
    cycle === undefined || span === undefined
      ? toFigure(budget, new Map(), today)
      : billsTake(budget, cycle, span, today);
  const average = averageSpending(view, today, billSpending(view));
  const status = budgetStatus(view, today);
  const planned = new Set<CategoryId>();
  const lines: PlanLine[] = [];
  for (const line of status.lines) {
    const target = line.budget.target;
    if (target.kind === 'buffer') continue;
    const category = target.kind === 'category' ? target.categoryId : null;
    if (category !== null) planned.add(category);
    const suggested = m(
      category === null ? 0n : (average.byCategory.get(category) ?? 0n),
    );
    lines.push({
      budgetId: line.budget.id,
      categoryId: category,
      tagId: target.kind === 'tag' ? target.tagId : null,
      current: line.planned,
      suggested,
      prefill: line.planned.amountMinor > 0 ? line.planned : suggested,
    });
  }
  for (const [category, amount] of average.byCategory) {
    if (category === null || planned.has(category) || amount <= 0n) continue;
    // Suggest only categories a budget can go on: expense categories the
    // budgets know about.
    if (view.budgets !== undefined && !view.budgets.categories.has(category)) {
      continue;
    }
    lines.push({
      budgetId: null,
      categoryId: category,
      tagId: null,
      current: m(0n),
      suggested: m(amount),
      prefill: m(amount),
    });
  }
  return {
    today,
    income: income.amount,
    savings,
    bills: bills.amount,
    toPlan: money(
      income.amount.amountMinor -
        savings.amountMinor -
        bills.amount.amountMinor,
      currency,
    ),
    lines,
    historyCycles: average.cycles,
    missingRates: [
      ...new Set([
        ...income.missingRates,
        ...bills.missingRates,
        ...average.missingRates,
      ]),
    ].sort(),
  };
}

export type EmergencyFund = Readonly<{
  /** Average spending per cycle over past cycles; zero without history. */
  monthlyExpenses: Money;
  historyCycles: number;
  /** The months the user aims at (3 to 6 is the usual range). */
  months: number;
  /** `months` of expenses, and the usual 3 and 6. */
  target: Money;
  targetLow: Money;
  targetHigh: Money;
  /** What the accounts that do not count toward the daily number hold. */
  saved: Money;
  /** Saved over target in hundredths of a percent, capped at 10000. */
  progressBasisPoints: number;
  /** How many months of expenses the savings cover; null without history. */
  monthsCovered: number | null;
  /**
   * What the fund gained since the day before the open cycle opened: its
   * balance now less its balance then (may be negative).
   */
  addedThisCycle: Money;
  /**
   * Whole cycles until `saved` reaches `target` if every cycle adds what
   * this one has so far (rounded up); 0 once the target is reached; null
   * when the target is unknown or nothing has been added this cycle.
   */
  cyclesToTarget: number | null;
  missingRates: readonly CurrencyCode[];
}>;

/** What the accounts outside the daily number held at the end of `date`. */
function savedOn(view: LedgerView, date: LocalDate) {
  const groups = groupsOn(view, date);
  return totalOn(
    view.rates,
    [...accountBalances(view.ledger, date)].flatMap(([id, balance]) =>
      groups.get(id) === 'off' ? [balance] : [],
    ),
    view.settings.defaultCurrency,
    date,
  );
}

/** Savings against a target of months of average expenses. */
export function emergencyFund(
  view: LedgerView,
  today: LocalDate,
): EmergencyFund {
  const currency = view.settings.defaultCurrency;
  const average = averageSpending(view, today);
  const months = view.settings.emergencyMonths ?? 3;
  const saved = savedOn(view, today);
  const cycles = cyclesOf(view, today);
  const cycle = cycleOn(cycles, today);
  const span = cycleSpan(view.ledger, cycles, cycle, today);
  const before = savedOn(
    { ...view, ledger: view.ledger.filter(span.before) },
    cycle.openedOn,
  );
  const added =
    BigInt(saved.amount.amountMinor) - BigInt(before.amount.amountMinor);
  const monthly = average.total;
  const target = monthly * BigInt(months);
  const savedMinor = BigInt(saved.amount.amountMinor);
  const progress =
    target <= 0n
      ? 0
      : Number(
          savedMinor <= 0n
            ? 0n
            : (savedMinor * 10_000n) / target > 10_000n
              ? 10_000n
              : (savedMinor * 10_000n) / target,
        );
  return {
    monthlyExpenses: money(Number(monthly), currency),
    historyCycles: average.cycles,
    months,
    target: money(Number(target), currency),
    targetLow: money(Number(monthly * 3n), currency),
    targetHigh: money(Number(monthly * 6n), currency),
    saved: saved.amount,
    progressBasisPoints: progress,
    monthsCovered:
      monthly <= 0n
        ? null
        : Math.floor((Number(savedMinor) * 10) / Number(monthly)) / 10,
    addedThisCycle: money(Number(added), currency),
    cyclesToTarget:
      target <= 0n
        ? null
        : savedMinor >= target
          ? 0
          : added <= 0n
            ? null
            : Number((target - savedMinor + added - 1n) / added),
    missingRates: [
      ...new Set([
        ...average.missingRates,
        ...saved.missingRates,
        ...before.missingRates,
      ]),
    ].sort(),
  };
}

/** Net worth at the end of `date` against the end of the day before the `days` days ending today. */
export function netWorthChange(
  view: LedgerView,
  today: LocalDate,
  days: number,
): Readonly<{ change: Money; missingRates: readonly CurrencyCode[] }> {
  const now = netWorthOn(view, today);
  const then = netWorthOn(view, addDays(today, -days));
  return {
    change: money(
      now.amount.amountMinor - then.amount.amountMinor,
      view.settings.defaultCurrency,
    ),
    missingRates: [
      ...new Set([...now.missingRates, ...then.missingRates]),
    ].sort(),
  };
}

export type NetWorthPoint = Readonly<{ date: LocalDate; amount: Money }>;

export type NetWorth = Readonly<{
  /** Every account, savings included, receivables and payables with their sign. */
  amount: Money;
  missingRates: readonly CurrencyCode[];
}>;

// Every user account, and what people owe the user and the user owes them
// (ADR 0024): receivables add, payables subtract, by their sign.
function countsInNetWorth(view: LedgerView, id: AccountId): boolean {
  const role = view.chart.get(id)?.systemRole;
  return role === null || role === 'receivables' || role === 'payables';
}

/** Net worth at the end of `date`: all accounts, in the default currency. */
export function netWorthOn(view: LedgerView, date: LocalDate): NetWorth {
  const balances = accountBalances(view.ledger, date);
  const user = (id: AccountId) => countsInNetWorth(view, id);
  const figure = totalOn(
    view.rates,
    [...balances].flatMap(([id, balance]) => (user(id) ? [balance] : [])),
    view.settings.defaultCurrency,
    date,
  );
  return { amount: figure.amount, missingRates: figure.missingRates };
}

/** Net worth for each day from `from` through `to`, from one pass over the ledger. */
export function netWorthSeries(
  view: LedgerView,
  from: LocalDate,
  to: LocalDate,
): { points: NetWorthPoint[]; missingRates: CurrencyCode[] } {
  const currency = view.settings.defaultCurrency;
  const sums = new Map<CurrencyCode, bigint>();
  const byDay = new Map<LocalDate, Map<CurrencyCode, bigint>>();
  for (const t of view.ledger) {
    if (t.occurredOn > to) continue;
    for (const p of t.postings) {
      if (!countsInNetWorth(view, p.accountId)) continue;
      const amount = BigInt(p.amount.amountMinor);
      if (t.occurredOn < from) {
        sums.set(
          p.amount.currency,
          (sums.get(p.amount.currency) ?? 0n) + amount,
        );
      } else {
        const day = byDay.get(t.occurredOn) ?? new Map<CurrencyCode, bigint>();
        day.set(p.amount.currency, (day.get(p.amount.currency) ?? 0n) + amount);
        byDay.set(t.occurredOn, day);
      }
    }
  }
  const points: NetWorthPoint[] = [];
  const missing = new Set<CurrencyCode>();
  for (let date = from; date <= to; date = addDays(date, 1)) {
    for (const [c, amount] of byDay.get(date) ?? []) {
      sums.set(c, (sums.get(c) ?? 0n) + amount);
    }
    const figure = totalOn(
      view.rates,
      [...sums].map(([c, sum]) => money(Number(sum), c)),
      currency,
      date,
    );
    for (const c of figure.missingRates) missing.add(c);
    points.push({ date, amount: figure.amount });
  }
  return { points, missingRates: [...missing].sort() };
}

export type WeeklyReview = Readonly<{
  /** The seven days ending today, and the seven before them. */
  from: LocalDate;
  to: LocalDate;
  spent: Money;
  previousSpent: Money;
  /** Largest spending categories of the week, biggest first (at most three). */
  topCategories: readonly Readonly<{
    categoryId: CategoryId | null;
    amount: Money;
  }>[];
  entries: number;
  leftToday: Money;
  free: Money;
  daysLeft: number;
  /**
   * What the week's balance adjustments added (negative: took); left out
   * when there are none. Not part of `spent`.
   */
  adjustments?: Money;
  /** Budgets whose spending passed what they had this period. */
  overBudget: number;
  /** Shortfall this period that cover paid, and what nothing covered. */
  covered: Money;
  uncovered: Money;
  missingRates: readonly CurrencyCode[];
}>;

// Refunds of the purchases a review counts, as negative lines on their own
// day. One refunded into savings, or of a purchase that is not counted,
// takes nothing back.
function refundedLines(
  view: LedgerView,
  today: LocalDate,
  spending: readonly CountedSpend[],
  missing: Set<CurrencyCode>,
): Pick<CountedSpend, 'date' | 'categoryId' | 'amount'>[] {
  const counted = new Set(spending.map((l) => l.entryId));
  const valuation = valuationOf(view, today);
  return liveRefunds(view).flatMap(({ refund, purchaseId }) => {
    const own = refundAccount(view.chart, refund);
    if (
      purchaseId === null ||
      !counted.has(purchaseId) ||
      own === null ||
      refund.occurredOn > today ||
      groupsOn(view, refund.occurredOn).get(own.accountId) !== 'on'
    ) {
      return [];
    }
    const values = valuation.values(refund);
    return refund.postings.flatMap((p, i) => {
      if (view.chart.get(p.accountId)?.systemRole !== 'expenses') return [];
      const worth = values[i];
      if (worth === null || worth === undefined) {
        missing.add(p.amount.currency);
        return [];
      }
      return [
        {
          date: refund.occurredOn,
          categoryId: p.categoryId,
          // A refund's legs are negative, and so are their values.
          amount: worth,
        },
      ];
    });
  });
}

/** The figures a weekly review shows, from the same ledger as every other. */
export function weeklyReview(
  input: LedgerView,
  today: LocalDate,
): WeeklyReview {
  const view = budgetView(input);
  const currency = view.settings.defaultCurrency;
  const from = addDays(today, -6);
  const previousFrom = addDays(today, -13);
  const missing = new Set<CurrencyCode>();
  // Like the pace figures: linked bill payments and reconcile adjustments
  // are not spending of the week.
  const lines = countedSpendLines(view, today, paceExclusions(view), missing);
  // Money lent is not spending of the week.
  const spending = lines.filter((l) => !l.loan);
  const week = spending.filter((l) => l.date >= from);
  const back = refundedLines(view, today, spending, missing);
  // Net of refunds dated in the same days, per category; never below zero.
  const net = (first: LocalDate, last: LocalDate) => {
    const sums = new Map<CategoryId | null, bigint>();
    for (const l of [...spending, ...back]) {
      if (l.date < first || l.date > last) continue;
      sums.set(l.categoryId, (sums.get(l.categoryId) ?? 0n) + l.amount);
    }
    return new Map([...sums].filter(([, amount]) => amount > 0n));
  };
  const byCategory = net(from, today);
  const total = (sums: ReadonlyMap<CategoryId | null, bigint>) =>
    [...sums.values()].reduce((a, b) => a + b, 0n);
  const status = budgetStatus(view, today);
  const daily = dailyFiguresOn(view, today);
  const adjusted = adjustmentsBetween(view, { from, to: today });
  for (const code of adjusted.missingRates) missing.add(code);
  return {
    from,
    to: today,
    ...(adjusted.total.amountMinor === 0
      ? {}
      : { adjustments: adjusted.total }),
    spent: money(Number(total(byCategory)), currency),
    previousSpent: money(
      Number(total(net(previousFrom, addDays(from, -1)))),
      currency,
    ),
    topCategories: [...byCategory]
      .sort(
        ([a, x], [b, y]) =>
          Number(y - x) || String(a ?? '').localeCompare(String(b ?? '')),
      )
      .slice(0, 3)
      .map(([categoryId, amount]) => ({
        categoryId,
        amount: money(Number(amount), currency),
      })),
    entries: new Set(week.map((l) => l.entryId)).size,
    leftToday: daily.leftToday,
    free: status.free,
    daysLeft: daily.daysLeft,
    overBudget: status.lines.filter((l) => l.overflow.amountMinor > 0).length,
    covered: status.covered.shortfall,
    uncovered: status.covered.uncovered,
    missingRates: [...new Set([...missing, ...daily.missingRates])].sort(),
  };
}
