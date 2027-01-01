import {
  addDays,
  daysBetween,
  money,
  type CurrencyCode,
  type LocalDate,
  type Money,
} from '@allotr/shared';
import { budgetView } from './withdrawal-links.ts';
import { accountIn } from '../ledger/chart.ts';
import type { AccountId, Transaction, TransactionId } from '../ledger/types.ts';
import { cycleEndOn, cycleSpan, cyclesOf } from './cycles.ts';
import { accountBalances } from '../ledger/balances.ts';
import {
  lessReserved,
  onBudgetSums,
  owedSums,
  everyday,
  paceExclusions,
  perDay,
  spentSums,
  toFigure,
  type Sums,
} from './daily.ts';
import { figureOf, merge, valued, type Valued } from './valuation.ts';
import type { Cycle, DailyFigures, Figure, LedgerView } from './types.ts';
import { entriesByDay } from '../ledger/indexes.ts';
import { FORECAST_HISTORY, spendingForecast } from './forecast.ts';

// Day-by-day series for charts (ADR 0020). Every figure comes from the same
// functions as today's figures, so a chart and /v1/today never disagree:
// the row for today carries today's allowance and available budget.

export type CycleDay = Readonly<{
  date: LocalDate;
  /** Pace spending dated that day (pace exclusions applied); null after today. */
  spent: Money | null;
  /** Pace spending from the cycle's first day through `date`; null after today. */
  cumulativeSpent: Money | null;
  /** Even-pace cumulative spending by the end of `date`, rounded down. */
  pace: Money;
  /** The even pace of `date` alone, rounded down. */
  dailyPace: Money;
  /** Available budget at the end of `date`; null after today. */
  availableEnd: Money | null;
  /** That day's allowance as of its start; null after today. */
  allowance: Money | null;
  /**
   * Where cumulative pace spending is heading (`spendingForecast`); null
   * before today. Today's row repeats `cumulativeSpent`, so the line starts
   * on the real one.
   */
  forecast: Money | null;
  /** Lower and upper 80% bounds of `forecast`; null where it is. */
  forecastLow: Money | null;
  forecastHigh: Money | null;
}>;

export type CycleDays = Readonly<{
  days: readonly CycleDay[];
  /**
   * What the pace line spreads over the cycle: pace spending so far plus
   * what is available, both as of today (or the cycle's last day, once it
   * has closed).
   */
  budget: Money;
  /** Currencies without a rate to the default one, left out of the figures. */
  missingRates: readonly CurrencyCode[];
}>;

// Floors toward negative infinity, as allowances do.
function floorDiv(total: bigint, n: bigint): bigint {
  const quotient = total / n;
  return total % n !== 0n && total < 0n ? quotient - 1n : quotient;
}

/** Spread spending by day of the cycle: its index from 0, and the amount. */
type SpreadDay = Readonly<{ at: number; amount: bigint }>;

type Fraction = readonly [top: bigint, bottom: bigint];
const plus = ([a, b]: Fraction, [c, d]: Fraction): Fraction =>
  b === d ? [a + c, b] : [a * d + c * b, b * d];

/**
 * The even pace of a cycle of `count` days (docs/domain.md "Pace
 * difference"). Everything there was to spend, spread spending included, is
 * divided evenly over the days; what is spread comes off the days it is
 * spread over, from its own day to the last. So a purchase never moves the
 * pace of the days before it, and the last day ends on `budget`.
 */
function evenPace(budget: bigint, spread: readonly SpreadDay[], count: number) {
  const days = BigInt(count);
  const parts = spread.map(({ at, amount }) => ({
    amount,
    at: BigInt(Math.max(0, Math.min(at, count - 1))),
  }));
  const whole = parts.reduce((sum, part) => sum + part.amount, budget);
  const floor = ([top, bottom]: Fraction) => floorDiv(top, bottom);
  return {
    /** Cumulative spending on pace by the end of day `at`, rounded down. */
    by: (at: number): bigint =>
      floor(
        parts.reduce<Fraction>(
          (sum, part) =>
            part.at > BigInt(at)
              ? sum
              : plus(sum, [
                  -part.amount * (BigInt(at) - part.at + 1n),
                  days - part.at,
                ]),
          [whole * BigInt(at + 1), days],
        ),
      ),
    /** The pace of day `at` alone, rounded down. */
    on: (at: number): bigint =>
      floor(
        parts.reduce<Fraction>(
          (sum, part) =>
            part.at > BigInt(at)
              ? sum
              : plus(sum, [-part.amount, days - part.at]),
          [whole, days],
        ),
      ),
  };
}

/** Days a catch-up takes at least, when the cycle has them. */
const CATCH_UP_DAYS = 7;

/**
 * What to keep to each day, from tomorrow through `until`, to make up for
 * what was overspent or spread (docs/domain.md "Making up for it").
 */
export type CatchUp = Readonly<{
  perDay: Money;
  days: number;
  until: LocalDate;
  /** The plan is the daily number itself, through to payday. */
  byNumber: boolean;
}>;

export type Pace = Readonly<{
  /**
   * How far spending is from the even pace today: the pace by the end of
   * today less pace spending so far. Positive is under pace, negative over.
   */
  diff: Money;
  /** Today's even pace alone. */
  daily: Money;
  /**
   * Null when there is nothing to make up for, or no day or money left to.
   */
  catchUp: CatchUp | null;
}>;

/**
 * Today's pace. It has the closed form of the `pace` and `cumulativeSpent` of
 * today's row in `cycleDays`, so the figures on screen always agree, without
 * walking the cycle.
 */
export function paceToday(
  input: LedgerView,
  figures: Pick<
    DailyFigures,
    | 'cycle'
    | 'cycleEnd'
    | 'today'
    | 'daysLeft'
    | 'paceSpent'
    | 'available'
    | 'dailyBase'
  >,
): Pace {
  const { cycle, today, paceSpent, available, daysLeft } = figures;
  const { currency } = paceSpent;
  const count = Math.max(1, daysBetween(cycle.openedOn, figures.cycleEnd));
  const at = Math.min(count - 1, daysBetween(cycle.openedOn, today));
  const spread = spreadDays(input, cycle, today);
  const budget = BigInt(paceSpent.amountMinor + available.amountMinor);
  const even = evenPace(budget, spread, count);
  // The pace as it was before anything was spread: what is made up for is
  // all that was spent past it, so afterwards a day is worth as much again.
  const gone = spread.reduce((sum, { amount }) => sum + amount, 0n);
  const first = evenPace(budget + gone, [], count);
  const over = paceSpent.amountMinor + Number(gone) - Number(first.by(at));
  const diff = Number(even.by(at)) - paceSpent.amountMinor;
  const daily = Number(even.on(at));
  return {
    diff: money(diff, currency),
    daily: money(daily, currency),
    catchUp: catchUp(
      over,
      Number(first.on(at)),
      today,
      daysLeft - 1,
      figures.dailyBase,
    ),
  };
}

// Takes about a week, or as long as it needs for no day to fall below half
// the pace, and never goes past the cycle. When tomorrow's daily number is no
// more than that, keeping to it until payday is the plan.
function catchUp(
  over: number,
  daily: number,
  today: LocalDate,
  daysAfter: number,
  dailyBase: Money,
): CatchUp | null {
  if (over <= 0 || daily <= 0 || daysAfter <= 0) return null;
  const number = Math.floor(dailyBase.amountMinor / daysAfter);
  if (number <= 0) return null;
  const days = Math.min(
    daysAfter,
    Math.max(CATCH_UP_DAYS, Math.ceil((2 * over) / daily)),
  );
  const perDay = daily - Math.ceil(over / days);
  const byNumber = perDay < 0 || perDay >= number;
  return {
    perDay: money(byNumber ? number : perDay, dailyBase.currency),
    days: byNumber ? daysAfter : days,
    until: addDays(today, byNumber ? daysAfter : days),
    byNumber,
  };
}

/** What was spread on each day of `cycle` through `today`. */
function spreadDays(
  input: LedgerView,
  cycle: Cycle,
  today: LocalDate,
): SpreadDay[] {
  const view = budgetView(input);
  const byDay = entriesByDay(view.ledger);
  const has = (date: LocalDate) =>
    byDay.get(date)?.some((t) => t.postings.some((p) => p.spread === true)) ===
    true;
  const dates: LocalDate[] = [];
  for (let date = cycle.openedOn; date <= today; date = addDays(date, 1)) {
    if (has(date)) dates.push(date);
  }
  if (dates.length === 0) return [];
  const excluded = paceExclusions(view);
  const span = cycleSpan(view.ledger, cyclesOf(view, today), cycle, today);
  return dates.map((date) => ({
    at: daysBetween(cycle.openedOn, date),
    amount: spentSums(view, date, date, excluded, span.has, today).value.spread
      .value,
  }));
}

/**
 * One row per day of `cycle`, from the day it opened to the day before
 * payday (through today while payday is overdue). A closed cycle has one
 * more row, for the day its closing paycheck opened the next: only what was
 * ordered before that paycheck, and the day's pace is the whole budget
 * (ADR 0039). Figures are in the default currency: available at each day's
 * rate, spending at what each entry cost (ADR 0050).
 */
export function cycleDays(
  input: LedgerView,
  cycle: Cycle,
  today: LocalDate,
): CycleDays {
  const view = budgetView(input);
  const cycles = cyclesOf(view, today);
  const end = cycle.closedOn ?? cycleEndOn(cycle, today);
  const closed = cycle.closedOn !== null;
  const lastDay = closed ? end : addDays(end, -1);
  const asOf = today < lastDay ? today : lastDay;
  const count = Math.max(1, daysBetween(cycle.openedOn, end));
  const rows = closed ? count + 1 : count;
  const span = cycleSpan(view.ledger, cycles, cycle, today);
  const excluded = paceExclusions(view);
  const currency = view.settings.defaultCurrency;
  const missing = new Set<CurrencyCode>();
  const noted = (result: Figure) => {
    for (const code of result.missingRates) missing.add(code);
    return result.amount;
  };
  const figure = (sums: Sums, date: LocalDate) =>
    noted(toFigure(view, sums, date));
  const spentFigure = (total: Valued) => noted(figureOf(total, currency));

  const past: {
    date: LocalDate;
    spent: Money;
    cumulativeSpent: Money;
    availableEnd: Money;
    allowance: Money;
  }[] = [];
  const cumulative = valued();
  const spread: SpreadDay[] = [];
  // Balances are folded once: to the day before the cycle, then day by day.
  const balances = new Map(accountBalances(view.ledger.filter(span.before)));
  const byDay = new Map<LocalDate, Transaction[]>();
  for (const t of view.ledger) {
    if (!span.has(t) || t.occurredOn > asOf) continue;
    byDay.set(t.occurredOn, [...(byDay.get(t.occurredOn) ?? []), t]);
  }
  for (let at = 0; at < rows; at += 1) {
    const date = addDays(cycle.openedOn, at);
    if (date > asOf) break;
    for (const t of byDay.get(date) ?? []) {
      for (const { accountId, amount } of t.postings) {
        const before = balances.get(accountId)?.amountMinor ?? 0;
        balances.set(
          accountId,
          money(before + amount.amountMinor, amount.currency),
        );
      }
    }
    const { value } = spentSums(view, date, date, excluded, span.has, today);
    const own = everyday(value);
    merge(cumulative, own);
    if (value.spread.value !== 0n)
      spread.push({ at, amount: value.spread.value });
    const available = lessReserved(
      view,
      cycles,
      // A bill paid on the closing paycheck's day is the next cycle's.
      closed && at === rows - 1 ? addDays(date, -1) : date,
      onBudgetSums(view, date, balances),
      owedSums(view, date, balances),
      cycle,
    );
    // The start of the day counts everything dated that day but the day's own
    // spending, as today's allowance does.
    const availableEnd = figure(available, date);
    const start = money(
      availableEnd.amountMinor +
        spentFigure(value.spent).amountMinor -
        spentFigure(value.spread).amountMinor,
      currency,
    );
    const daysLeft = Math.max(1, daysBetween(date, cycleEndOn(cycle, date)));
    past.push({
      date,
      spent: spentFigure(own),
      cumulativeSpent: spentFigure(cumulative),
      availableEnd,
      allowance: perDay(start, daysLeft),
    });
  }

  const latest = past.at(-1);
  const budget = BigInt(
    latest === undefined
      ? 0
      : latest.cumulativeSpent.amountMinor + latest.availableEnd.amountMinor,
  );
  const anchor = latest?.cumulativeSpent.amountMinor ?? 0;
  const forecast = spendingForecast(
    spendingHistory(view, cycle, today, past, excluded),
    Array.from({ length: rows - past.length }, (_, i) =>
      addDays(cycle.openedOn, past.length + i),
    ),
  );
  const even = evenPace(budget, spread, count);
  const days = Array.from({ length: rows }, (_, at): CycleDay => {
    const on = Math.min(at, count - 1);
    // The closing paycheck's row has the whole budget, as the last day does.
    const pace = money(Number(even.by(on)), currency);
    const dailyPace = money(Number(even.on(on)), currency);
    const row = past[at];
    if (row !== undefined) {
      const start = at === past.length - 1 ? row.cumulativeSpent : null;
      return {
        ...row,
        pace,
        dailyPace,
        forecast: start,
        forecastLow: start,
        forecastHigh: start,
      };
    }
    const point = forecast[at - past.length];
    const ahead = (offset: number | undefined) =>
      // Nothing to project from before the first day with figures.
      latest === undefined || offset === undefined
        ? null
        : money(anchor + offset, currency);
    return {
      date: addDays(cycle.openedOn, at),
      spent: null,
      cumulativeSpent: null,
      pace,
      dailyPace,
      availableEnd: null,
      allowance: null,
      forecast: ahead(point?.mid),
      forecastLow: ahead(point?.low),
      forecastHigh: ahead(point?.high),
    };
  });
  return {
    days,
    budget: money(Number(budget), currency),
    missingRates: [...missing].sort(),
  };
}

/**
 * Daily pace spending the forecast learns from: the `FORECAST_HISTORY` full
 * days before the cycle's latest day with figures, reaching back into
 * earlier cycles but not before the ledger's first entry. Today's partial
 * day counts only when there is no full day yet.
 */
function spendingHistory(
  view: LedgerView,
  cycle: Cycle,
  today: LocalDate,
  past: readonly { date: LocalDate; spent: Money }[],
  excluded: ReadonlySet<TransactionId>,
): { date: LocalDate; spent: number }[] {
  const latest = past.at(-1);
  if (latest === undefined) return [];
  let first = latest.date;
  for (const t of view.ledger) if (t.occurredOn < first) first = t.occurredOn;
  const from = addDays(latest.date, -FORECAST_HISTORY);
  const before: { date: LocalDate; spent: number }[] = [];
  for (
    let date = from > first ? from : first;
    date < cycle.openedOn;
    date = addDays(date, 1)
  ) {
    const { value } = spentSums(view, date, date, excluded, undefined, today);
    before.push({ date, spent: Number(everyday(value).value) });
  }
  const full = [
    ...before,
    ...past.slice(0, -1).map((row) => ({
      date: row.date,
      spent: row.spent.amountMinor,
    })),
  ].slice(-FORECAST_HISTORY);
  return full.length > 0
    ? full
    : [{ date: latest.date, spent: latest.spent.amountMinor }];
}

/**
 * An account's balance at the end of each day from `from` through `to`, in
 * its own currency, from one pass over the ledger.
 */
export function balanceHistory(
  view: LedgerView,
  id: AccountId,
  from: LocalDate,
  to: LocalDate,
): { date: LocalDate; balance: Money }[] {
  const account = accountIn(view.chart, id);
  let balance = 0n;
  const byDay = new Map<LocalDate, bigint>();
  for (const t of view.ledger) {
    if (t.occurredOn > to) continue;
    for (const posting of t.postings) {
      if (posting.accountId !== id) continue;
      const amount = BigInt(posting.amount.amountMinor);
      if (t.occurredOn < from) balance += amount;
      else byDay.set(t.occurredOn, (byDay.get(t.occurredOn) ?? 0n) + amount);
    }
  }
  const points: { date: LocalDate; balance: Money }[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) {
    balance += byDay.get(date) ?? 0n;
    points.push({ date, balance: money(Number(balance), account.currency) });
  }
  return points;
}
