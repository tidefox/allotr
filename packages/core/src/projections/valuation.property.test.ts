import { addDays, money, parseRate, type CurrencyCode } from '@allotr/shared';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { expense, opening, refund } from '../ledger/build.ts';
import { lend, repayment } from '../ledger/ious.ts';
import { food, meta } from '../ledger/testing.ts';
import { accountId, type Transaction } from '../ledger/types.ts';
import { cycleAllocation } from './allocation.ts';
import { budgetStatus } from './budget-status.ts';
import { budgetId } from './budgets.ts';
import { calendar } from './calendar.ts';
import { categoryTotalsBetween } from './category-summary.ts';
import { cyclesOf } from './cycles.ts';
import { dailyFiguresOn } from './daily.ts';
import { dayNetTotals } from './day-totals.ts';
import { cycleReports } from './history.ts';
import { iouId, type Iou } from './ious.ts';
import { paydayPlan, weeklyReview } from './plan.ts';
import type { RefundLink } from './refunds.ts';
import { cycleDays } from './series.ts';
import {
  card,
  chart,
  day,
  settings,
  usd,
  view,
  wallet,
  must,
} from './testing.ts';
import type { ExchangeRate, LedgerView } from './types.ts';
import { valuationOf } from './valuation.ts';

// Invariants of what an entry costs (ADR 0050) over random foreign spending
// and rates. fast-check prints the seed of any failure.

const start = day('2026-03-01');
const today = day('2026-03-07');
const yen = accountId('card-JPY');
const dinar = accountId('card-KWD');
const accounts = [card, wallet, yen, dinar] as const;
const currencies = ['USD', 'EUR', 'JPY', 'KWD'] as const;

const buyArb = fc.record({
  day: fc.nat(6),
  account: fc.nat(3),
  amounts: fc.array(fc.integer({ min: 1, max: 500_000 }), {
    minLength: 1,
    maxLength: 3,
  }),
  /**
   * A price in another currency: euros from the dollar card, or dollars from
   * a foreign one.
   */
  price: fc.option(fc.integer({ min: 3, max: 500_000 }), { nil: undefined }),
});

const rateArb = fc.record({
  base: fc.constantFrom('EUR', 'JPY', 'KWD'),
  day: fc.integer({ min: -3, max: 6 }),
  value: fc.integer({ min: 1, max: 40_000 }),
});

const toRate = (r: {
  base: string;
  day: number;
  value: number;
}): ExchangeRate => ({
  base: r.base as CurrencyCode,
  quote: usd,
  rate: parseRate(
    `${String(Math.floor(r.value / 10_000))}.${String(r.value % 10_000).padStart(4, '0')}`,
  ),
  asOf: addDays(start, r.day),
});

const categories = [food, 'fun', 'transit'].map((c) => c as typeof food);

type Buy = {
  day: number;
  account: number;
  amounts: number[];
  price?: number | undefined;
};

function purchase(buy: Buy): Transaction {
  const on = meta(addDays(start, buy.day));
  const total = buy.amounts.reduce((a, b) => a + b, 0);
  const priced = buy.price !== undefined;
  const paid = must(currencies[buy.account]);
  const foreign = paid === 'USD' ? 'EUR' : 'USD';
  const currency = priced ? foreign : paid;
  const lines = buy.amounts.map((amount, i) => ({
    categoryId: must(categories[i]),
    amount: money(amount, currency),
  }));
  return expense(chart, on, {
    accountId: must(accounts[buy.account]),
    amount: money(priced ? must(buy.price) : total, paid),
    ...(priced ? { foreignAmount: money(total, foreign) } : {}),
    ...(lines.length === 1
      ? { categoryId: must(lines[0]).categoryId }
      : { lines }),
  });
}

function asView(
  entries: readonly Transaction[],
  rates: readonly ExchangeRate[],
  overrides: Partial<LedgerView> = {},
): LedgerView {
  const openings = accounts.map((id, i) =>
    opening(chart, meta(start), {
      accountId: id,
      amount: money(100_000_000, must(currencies[i])),
    }),
  );
  return view([...openings, ...entries], {
    rates,
    settings: settings({ startedOn: start }),
    budgets: {
      // A budget on each category, so every line is counted by one.
      budgets: categories.map((categoryId) => ({
        id: budgetId(categoryId),
        name: categoryId,
        target: { kind: 'category' as const, categoryId },
        mode: 'daily' as const,
        leftover: 'free' as const,
        startedOn: start,
        endedOn: null,
        amounts: [{ from: start, amount: money(1_000_000_000, 'USD') }],
      })),
      categories: new Map(
        categories.map((c) => [c, { parent: null, mergedInto: null }]),
      ),
      entryTags: new Map(),
    },
    ...overrides,
  });
}

/** What each surface says was spent from the first day through today. */
function surfaces(v: LedgerView, entries: readonly Transaction[]) {
  const sum = (amounts: Iterable<number>) =>
    [...amounts].reduce((a, b) => a + b, 0);
  const range = { from: start, to: today, asOf: today };
  const allocation = cycleAllocation(v, today);
  const days = cycleDays(v, must(cyclesOf(v, today)[0]), today).days;
  const daily = dailyFiguresOn(v, today);
  return {
    budgets: sum(budgetStatus(v, today).lines.map((l) => l.spent.amountMinor)),
    categories: sum(
      categoryTotalsBetween(v, range, 'expenses').totals.map(
        (t) => t.amount.amountMinor,
      ),
    ),
    cycleReport: must(cycleReports(v, today)[0]).spending.amountMinor,
    cycleSpent: daily.cycleSpent.amountMinor,
    paceSpent: daily.paceSpent.amountMinor,
    allocation: allocation.spent.amountMinor,
    chart: must(
      days.findLast((d) => d.cumulativeSpent !== null)?.cumulativeSpent,
    ).amountMinor,
    calendar: sum(
      calendar(v, start, today, today).days.map(
        (d) => d.spent?.amountMinor ?? 0,
      ),
    ),
    weekly: weeklyReview(v, today).spent.amountMinor,
    dayTotals:
      0 - sum(dayNetTotals(v, entries, today).map((t) => t.net.amountMinor)),
  };
}

const agree = (figures: Record<string, number>) => {
  expect(figures).toEqual(
    Object.fromEntries(
      Object.keys(figures).map((key) => [key, figures['budgets']]),
    ),
  );
};

describe('entry-day values', () => {
  it('agree on every surface, and the allocation adds up', async () => {
    await fc.assert(
      fc.property(
        fc.array(buyArb, { minLength: 1, maxLength: 6 }),
        fc.array(rateArb, { maxLength: 10 }),
        (buys, rates) => {
          const entries = buys.map(purchase);
          const v = asView(entries, rates.map(toRate));
          agree(surfaces(v, entries));
          const a = cycleAllocation(v, today);
          const parts = [
            a.paidBills,
            a.savings,
            a.spent,
            a.reserved,
            a.free,
            a.other,
          ];
          expect(parts.reduce((s, p) => s + p.amountMinor, 0)).toBe(
            a.start.amountMinor,
          );
          const daily = dailyFiguresOn(v, today);
          expect(daily.startOfDay.amountMinor).toBe(
            daily.available.amountMinor + daily.spentToday.amountMinor,
          );
          expect(daily.free.amountMinor).toBe(
            daily.available.amountMinor - daily.held.amountMinor,
          );
          paydayPlan(v, today);
        },
      ),
      { numRuns: 60 },
    );
  });

  it('are not changed by a rate added later', async () => {
    await fc.assert(
      fc.property(
        fc.array(buyArb, { minLength: 1, maxLength: 6 }),
        fc.array(rateArb, { maxLength: 8 }),
        rateArb,
        (buys, rates, added) => {
          const entries = buys.map(purchase);
          const before = rates.map(toRate);
          const extra = toRate(added);
          const values = (list: readonly ExchangeRate[]) =>
            valuationOf(asView(entries, list), today);
          const settled = entries.filter((t) => {
            const paid = must(t.postings[0]).amount.currency;
            // Paid or priced in the default currency, or a rate was already
            // known on its day and the new one is dated after it.
            return (
              t.postings.some((p) => p.amount.currency === 'USD') ||
              (extra.asOf > t.occurredOn &&
                before.some((r) => r.base === paid && r.asOf <= t.occurredOn))
            );
          });
          const was = values(before);
          const is = values([...before, extra]);
          for (const t of settled) {
            expect(is.values(t)).toEqual(was.values(t));
          }
        },
      ),
      { numRuns: 100 },
    );
  });

  it('are given back exactly by refunds and repayments in parts', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 4, max: 100_000 }),
        fc.array(fc.integer({ min: 1, max: 99 }), {
          minLength: 1,
          maxLength: 4,
        }),
        fc.array(rateArb, { minLength: 1, maxLength: 6 }),
        (amount, cuts, rates) => {
          // The amount in up to five parts that add up to it.
          const marks = [
            ...new Set(cuts.map((c) => Math.floor((amount * c) / 100))),
          ]
            .filter((m) => m > 0 && m < amount)
            .sort((a, b) => a - b);
          const parts = [...marks, amount].map(
            (mark, i) => mark - (i === 0 ? 0 : must(marks[i - 1])),
          );
          const euros = (n: number) => money(n, 'EUR');
          const bought = expense(chart, meta('2026-03-02'), {
            accountId: wallet,
            amount: euros(amount),
            categoryId: food,
          });
          const back = parts.map((part) =>
            refund(chart, meta('2026-03-05'), {
              accountId: wallet,
              lines: [{ categoryId: food, amount: euros(part) }],
            }),
          );
          const lent = lend(chart, meta('2026-03-02'), {
            accountId: wallet,
            owed: [euros(amount)],
          });
          const repaid = parts.map((part) =>
            repayment(chart, meta('2026-03-06'), {
              accountId: wallet,
              direction: 'owed-to-me',
              amount: euros(part),
            }),
          );
          const iou: Iou = {
            id: iouId('i1'),
            direction: 'owed-to-me',
            person: 'Sam',
            amount: euros(amount),
            originId: lent.id,
            recordedOn: day('2026-03-02'),
            dueOn: null,
            settlements: repaid.map((t, i) => ({
              id: `s${String(i)}`,
              transactionId: t.id,
              kind: 'repayment',
              amount: euros(must(parts[i])),
              on: t.occurredOn,
              at: t.createdAt,
            })),
          };
          const entries = [bought, ...back, lent, ...repaid];
          const v = asView(entries, rates.map(toRate), {
            refundLinks: back.map((r): RefundLink => ({
              refundId: r.id,
              purchaseId: bought.id,
            })),
            ious: { ious: [iou], writeOffAfterDays: 90 },
          });
          const valuation = valuationOf(v, today);
          // The wallet's side of each entry.
          const total = (list: readonly Transaction[]) =>
            list.reduce((s, t) => s + (valuation.values(t)[0] ?? 0n), 0n);
          expect(total(back)).toBe(-total([bought]));
          expect(total(repaid)).toBe(-total([lent]));
          expect(surfaces(v, [bought, ...back]).categories).toBe(0);
        },
      ),
      { numRuns: 60 },
    );
  });
});
