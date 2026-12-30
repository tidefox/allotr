import type { CurrencyCode, LocalDate, Money } from '@allotr/shared';
import type {
  CategoryId,
  Transaction,
  TransactionId,
} from '../ledger/types.ts';
import { cycleSpan, cyclesOf } from './cycles.ts';
import { isEarnings } from './income-class.ts';
import { totalOn } from './rates.ts';
import {
  figureOf,
  merge,
  sumValued,
  valued,
  type Valued,
} from './valuation.ts';
import {
  cycleSnapshot,
  cycleValues,
  type CategoryTotal,
  type ValuedTotal,
} from './snapshot.ts';
import type { Cycle, Figure, LedgerView } from './types.ts';

// Cycle history (FR-W2): each cycle's snapshot in the default currency, at
// the rate of the cycle's last day (ADR 0010), and the entries that
// amended it after it closed (FR-C6). Snapshots are never stored, so
// "amended" is read from when entries were recorded: after the paycheck
// that closed the cycle. Reversals and edits keep the original date, so
// they count; an import stamps one instant on every row, so it never does.

/** An entry dated in a closed cycle, recorded after the cycle closed. */
export type Amendment = Readonly<{
  transactionId: TransactionId;
  occurredOn: LocalDate;
  /** When it was recorded (ISO 8601 UTC). */
  recordedAt: string;
}>;

export type GroupTotals = Readonly<{ on: Money; off: Money }>;

export type CycleReport = Readonly<{
  cycle: Cycle;
  /** The last day it covers: the day before it closed, or today. */
  lastDay: LocalDate;
  /** At the end of the day before it opened, plus accounts opened during it. */
  opening: GroupTotals;
  /** At the end of `lastDay`. */
  closing: GroupTotals;
  /** Earnings: `earned` and `passive` income (docs/domain.md "Income classes"). */
  income: Money;
  /** Gifts and refunds: money that came in but was not earned. */
  otherInflows: Money;
  /** Spending of the user's own money: outside-funded expenses are apart. */
  spending: Money;
  /** Outside-funded expenses (docs/domain.md "Funding"), shown muted. */
  outsideSpending: Money;
  /**
   * What balance adjustments added (negative: took); left out when there
   * are none. Not part of income or spending.
   */
  adjustments?: Money;
  /** Largest first; a merged category counts as the one it merged into. */
  incomeByCategory: readonly CategoryTotal[];
  spendingByCategory: readonly CategoryTotal[];
  outsideByCategory: readonly CategoryTotal[];
  /** Available budget at the end of `lastDay`. */
  leftover: Money;
  savingsNetChange: Money;
  /** Oldest first; always empty for the open cycle. */
  amendments: readonly Amendment[];
  /** Currencies without a rate on `lastDay`, left out of the figures. */
  missingRates: readonly CurrencyCode[];
}>;

function isPaycheck(view: LedgerView, entry: Transaction): boolean {
  return (
    entry.kind === 'income' &&
    entry.postings.some(
      (p) => p.categoryId !== null && view.paycheckCategories.has(p.categoryId),
    )
  );
}

/**
 * The entries dated in `cycle` that were recorded after it closed: after
 * the first paycheck dated the day it closed was recorded. Undone and
 * edited paychecks count too, so correcting the paycheck later never
 * hides an amendment; a paycheck undone and logged again counts from the
 * first one.
 */
export function amendmentsOf(
  view: LedgerView,
  cycles: readonly Cycle[],
  cycle: Cycle,
  today: LocalDate,
): Amendment[] {
  const { closedOn } = cycle;
  if (closedOn === null) return [];
  const closedAt = Math.min(
    ...view.ledger
      .filter((t) => t.occurredOn === closedOn && isPaycheck(view, t))
      .map((t) => Date.parse(t.createdAt)),
  );
  if (!Number.isFinite(closedAt)) return [];
  const span = cycleSpan(view.ledger, cycles, cycle, today);
  // A paycheck dated the closing day that is ordered before the cut (an
  // undone one, replaced by the one that closed the cycle) is not an edit
  // of the cycle.
  const paychecks = new Set(
    view.ledger.filter((t) => isPaycheck(view, t)).map((t) => t.id),
  );
  const isCut = (t: Transaction) =>
    t.occurredOn === closedOn &&
    (paychecks.has(t.id) ||
      (t.reversesId !== null && paychecks.has(t.reversesId)));
  return view.ledger
    .filter(
      (t) => span.has(t) && !isCut(t) && Date.parse(t.createdAt) > closedAt,
    )
    .map((t) => ({
      transactionId: t.id,
      occurredOn: t.occurredOn,
      recordedAt: t.createdAt,
    }))
    .sort(
      (a, b) =>
        Date.parse(a.recordedAt) - Date.parse(b.recordedAt) ||
        a.transactionId.localeCompare(b.transactionId),
    );
}

/** Every cycle up to `today`, oldest first, the open one last. */
export function cycleReports(
  view: LedgerView,
  today: LocalDate,
  /** Merged categories and the category each was merged into. */
  mergedInto: ReadonlyMap<CategoryId, CategoryId> = new Map(),
  /** Only the cycle that opened on this day, when given. */
  openedOn?: LocalDate,
): CycleReport[] {
  const cycles = cyclesOf(view, today);
  const target = view.settings.defaultCurrency;
  const wanted =
    openedOn === undefined
      ? cycles
      : cycles.filter((cycle) => cycle.openedOn === openedOn);
  return wanted.map((cycle) => {
    const snapshot = cycleSnapshot(view, cycle, today, cycles);
    const { lastDay } = snapshot;
    const missing = new Set<CurrencyCode>();
    const figure = (amounts: Iterable<Money>): Money => {
      const result: Figure = totalOn(view.rates, amounts, target, lastDay);
      for (const currency of result.missingRates) missing.add(currency);
      return result.amount;
    };
    const groups = (balances: typeof snapshot.opening): GroupTotals => ({
      on: figure(balances.on.values()),
      off: figure(balances.off.values()),
    });
    // Spending and income are what each entry cost or brought in (ADR 0050);
    // what was held is converted at the rate of the last day.
    const values = cycleValues(view, cycle, today, cycles);
    const worth = (totals: readonly ValuedTotal[]): Money => {
      const result = figureOf(sumValued(totals.map((t) => t.total)), target);
      for (const currency of result.missingRates) missing.add(currency);
      return result.amount;
    };
    const byCategory = (totals: readonly ValuedTotal[]): CategoryTotal[] => {
      const byKey = new Map<CategoryId | null, Valued>();
      for (const { categoryId, total } of totals) {
        const key =
          categoryId === null
            ? null
            : (mergedInto.get(categoryId) ?? categoryId);
        const sum = byKey.get(key) ?? valued();
        byKey.set(key, sum);
        merge(sum, total);
      }
      return [...byKey]
        .map(([categoryId, total]) => ({
          categoryId,
          amount: worth([{ categoryId, total }]),
        }))
        .filter(({ amount }) => amount.amountMinor !== 0)
        .sort(
          (a, b) =>
            b.amount.amountMinor - a.amount.amountMinor ||
            (a.categoryId ?? '').localeCompare(b.categoryId ?? ''),
        );
    };

    const adjusted = figure(snapshot.adjustments);
    return {
      cycle,
      lastDay,
      ...(adjusted.amountMinor === 0 ? {} : { adjustments: adjusted }),
      opening: groups(snapshot.opening),
      closing: groups(snapshot.closing),
      income: worth(
        values.income.filter((t) => isEarnings(view, t.categoryId)),
      ),
      otherInflows: worth(
        values.income.filter((t) => !isEarnings(view, t.categoryId)),
      ),
      spending: worth(values.spending),
      outsideSpending: worth(values.outsideSpending),
      incomeByCategory: byCategory(values.income),
      spendingByCategory: byCategory(values.spending),
      outsideByCategory: byCategory(values.outsideSpending),
      leftover: figure(snapshot.leftover.map((entry) => entry.leftover)),
      savingsNetChange: figure(snapshot.savingsNetChange),
      amendments: amendmentsOf(view, cycles, cycle, today),
      missingRates: [...missing].sort(),
    };
  });
}
