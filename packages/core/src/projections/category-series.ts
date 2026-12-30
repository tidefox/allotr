import {
  addDays,
  lastDayOfMonth,
  localDate,
  money,
  type CurrencyCode,
  type LocalDate,
  type Money,
} from '@allotr/shared';
import type { CategoryId, Transaction } from '../ledger/types.ts';
import { cycleSpan } from './cycles.ts';
import { categoryTotalsBetween, rollUpCategories } from './category-summary.ts';
import type { Cycle, LedgerView } from './types.ts';

// Category spending across consecutive periods, for the trends chart. Each
// point is exactly what the single-period category summary reports for that
// period (a subcategory counts in its top-level parent, a merged category in
// the one it merged into, each entry at what it cost), so the series never
// disagrees with the summary. Computed, never stored.

/**
 * An inclusive run of days; `within` narrows it to part of its first and
 * last days, as a cycle cut at its paycheck is (ADR 0039).
 */
export type SeriesPeriod = Readonly<{
  from: LocalDate;
  to: LocalDate;
  within?: ((t: Transaction) => boolean) | undefined;
}>;

/** One top-level category (or null: no category) across the periods. */
export type SeriesGroup = Readonly<{
  categoryId: CategoryId | null;
  /** One amount per period, oldest first, zero where nothing was booked. */
  points: readonly Money[];
  /** `points` averaged over every period, rounded down; see `averageOf`. */
  average: Money;
  /**
   * The last period's `points` entry against `average`, in basis points,
   * signed and truncated toward zero. Null with a single period or an
   * average that is not positive; see `changeBp`.
   */
  changeBp: number | null;
}>;

export type CategorySeries = Readonly<{
  periods: readonly SeriesPeriod[];
  /** Largest total across the periods first. */
  groups: readonly SeriesGroup[];
  /** Everything spent in each period; the sum of the groups' points. */
  totals: readonly Money[];
  /** `totals` averaged over every period, rounded down. */
  totalAverage: Money;
  missingRates: readonly CurrencyCode[];
}>;

/**
 * The `count` cycles up to and including the one opened on `endingOn`,
 * oldest first. The open cycle runs through `today`; a closed one through the
 * day the next opened, up to that paycheck. Fewer are returned if history is
 * shorter.
 */
export function cyclePeriods(
  ledger: readonly Transaction[],
  cycles: readonly Cycle[],
  endingOn: LocalDate,
  count: number,
  today: LocalDate,
): SeriesPeriod[] {
  const end = cycles.findIndex((c) => c.openedOn === endingOn);
  if (end < 0) return [];
  return cycles.slice(Math.max(0, end + 1 - count), end + 1).map((c) => ({
    from: c.openedOn,
    to: c.closedOn ?? today,
    within: cycleSpan(ledger, cycles, c, today).has,
  }));
}

/** The `count` calendar months ending with `endMonth` (`YYYY-MM`), oldest first. */
export function monthPeriods(endMonth: string, count: number): SeriesPeriod[] {
  const periods: SeriesPeriod[] = [];
  let first = localDate(`${endMonth}-01`);
  for (let i = 0; i < count; i += 1) {
    periods.unshift({ from: first, to: lastDayOfMonth(first) });
    first = localDate(`${addDays(first, -1).slice(0, 7)}-01`);
  }
  return periods;
}

/**
 * The mean of `points` over all of them, zero periods included and the
 * running period too, rounded down in whole minor units. Zero with no
 * points.
 */
export function averageOf(
  points: readonly Money[],
  currency: CurrencyCode,
): Money {
  if (points.length === 0) return money(0, currency);
  const sum = points.reduce((acc, p) => acc + BigInt(p.amountMinor), 0n);
  const n = BigInt(points.length);
  const quotient = sum / n;
  const floored = sum % n !== 0n && sum < 0n ? quotient - 1n : quotient;
  return money(Number(floored), currency);
}

/**
 * How far `current` is above (positive) or below (negative) `average`, in
 * basis points of `average`, truncated toward zero so -12.4% reads as 12%
 * down, never 13%. Null when `average` is not positive, since a change from
 * nothing has no percentage. Pure integer arithmetic. The baseline is the
 * floored average the series reports, so the figure can be checked by hand.
 */
export function changeBp(current: Money, average: Money): number | null {
  if (average.amountMinor <= 0) return null;
  const diff = BigInt(current.amountMinor) - BigInt(average.amountMinor);
  return Number((diff * 10_000n) / BigInt(average.amountMinor));
}

/**
 * Spending per top-level category for each of `periods`, in the default
 * currency. `periods` must be ordered and not overlap; nothing else is
 * assumed, so months and cycles both work.
 */
export function categorySeries(
  view: LedgerView,
  periods: readonly SeriesPeriod[],
  parentOf: ReadonlyMap<CategoryId, CategoryId | null>,
  mergedInto: ReadonlyMap<CategoryId, CategoryId> = new Map(),
  /** The day asked about; the end of the last period when omitted. */
  asOf: LocalDate | undefined = periods.at(-1)?.to,
): CategorySeries {
  const currency = view.settings.defaultCurrency;
  const missing = new Set<CurrencyCode>();
  const perPeriod = periods.map((period) => {
    const spending = categoryTotalsBetween(
      view,
      { ...period, asOf },
      'expenses',
      mergedInto,
    );
    for (const code of spending.missingRates) missing.add(code);
    return rollUpCategories(spending.totals, parentOf);
  });
  const ids = new Set(perPeriod.flatMap((p) => p.map((g) => g.categoryId)));
  const groups = [...ids].map((categoryId) => {
    const points = perPeriod.map(
      (inPeriod) =>
        inPeriod.find((g) => g.categoryId === categoryId)?.amount ??
        money(0, currency),
    );
    const average = averageOf(points, currency);
    const last = points[points.length - 1];
    return {
      categoryId,
      points,
      average,
      changeBp:
        points.length < 2 || last === undefined
          ? null
          : changeBp(last, average),
    };
  });
  const sum = (points: readonly Money[]) =>
    points.reduce((acc, p) => acc + p.amountMinor, 0);
  groups.sort(
    (a, b) =>
      sum(b.points) - sum(a.points) ||
      (a.categoryId ?? '').localeCompare(b.categoryId ?? ''),
  );
  const totals = periods.map((_, i) =>
    money(
      groups.reduce((acc, g) => acc + (g.points[i]?.amountMinor ?? 0), 0),
      currency,
    ),
  );
  return {
    periods,
    groups,
    totals,
    totalAverage: averageOf(totals, currency),
    missingRates: [...missing].sort(),
  };
}
