import { addDays, money } from '@allotr/shared';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { commit, expense, refund } from '../ledger/build.ts';
import { reverse } from '../ledger/reverse.ts';
import { food, meta } from '../ledger/testing.ts';
import {
  categoryId,
  transactionId,
  type Transaction,
} from '../ledger/types.ts';
import { budgetId, type Budget, type DailyMode } from './budgets.ts';
import { coverPreview } from './budget-status.ts';
import { budgetFold, dailyFiguresOn } from './daily.ts';
import { cycleDays } from './series.ts';
import { card, chart, day, openingUsd, settings, view } from './testing.ts';
import type { LedgerView } from './types.ts';

// Spread spending (ADR 0054, docs/domain.md "Spread spending"): it lowers
// every day left instead of using up its own.

const home = categoryId('home');
const usd = (minor: number) => money(minor, 'USD');
const today = day('2026-03-10');

// 6,600.00 on 10 March with payday on 1 April: 22 days at 300.00.
const start = openingUsd('2026-03-01', 660_000);

const buy = (on: string, minor: number, spread: boolean, category = home) =>
  expense(chart, meta(on), {
    accountId: card,
    amount: usd(minor),
    categoryId: category,
    spread,
  });

const split = (on: string, foodMinor: number, homeMinor: number) =>
  expense(chart, meta(on), {
    accountId: card,
    amount: usd(foodMinor + homeMinor),
    lines: [
      { categoryId: food, amount: usd(foodMinor) },
      { categoryId: home, amount: usd(homeMinor), spread: true },
    ],
  });

const ledgerView = (
  ledger: readonly Transaction[],
  extra: Partial<LedgerView> = {},
) =>
  view([start, ...ledger], {
    settings: settings({ startedOn: day('2026-03-01') }),
    ...extra,
  });

const budget = (
  id: string,
  category: typeof home,
  minor: number,
  mode: Budget['mode'],
): Budget => ({
  id: budgetId(id),
  name: id,
  target: { kind: 'category', categoryId: category },
  mode,
  leftover: 'free',
  startedOn: day('2026-03-01'),
  endedOn: null,
  amounts: [{ from: day('2026-03-01'), amount: usd(minor) }],
});

const withBudgets = (budgets: readonly Budget[]): Partial<LedgerView> => ({
  budgets: {
    budgets,
    categories: new Map(),
    entryTags: new Map(),
  },
});

describe('spread spending', () => {
  it('lowers the allowance instead of what is left of it', () => {
    const own = dailyFiguresOn(
      ledgerView([buy('2026-03-10', 50_000, false)]),
      today,
    );
    expect(own.todayAllowance).toEqual(usd(30_000));
    expect(own.leftToday).toEqual(usd(-20_000));

    const spread = dailyFiguresOn(
      ledgerView([buy('2026-03-10', 50_000, true)]),
      today,
    );
    expect(spread).toMatchObject({
      todayAllowance: usd(27_727),
      leftToday: usd(27_727),
      spentToday: usd(0),
      spreadToday: usd(50_000),
      cycleSpent: usd(50_000),
      cycleSpread: usd(50_000),
      paceSpent: usd(0),
    });
  });

  it('divides a split by its lines', () => {
    const figures = dailyFiguresOn(
      ledgerView([split('2026-03-10', 10_000, 50_000)]),
      today,
    );
    expect(figures).toMatchObject({
      todayAllowance: usd(27_727),
      leftToday: usd(17_727),
      spentToday: usd(10_000),
      spreadToday: usd(50_000),
    });
  });

  it('is undone whole', () => {
    const entry = split('2026-03-10', 10_000, 50_000);
    const undo = reverse(chart, [entry], entry.id, {
      id: transactionId('undo'),
      createdAt: '2026-03-10T12:00:00.000Z',
    });
    expect(undo.postings.some((p) => p.spread === true)).toBe(true);
    const figures = dailyFiguresOn(ledgerView([entry, undo]), today);
    expect(figures).toMatchObject({
      leftToday: usd(30_000),
      spentToday: usd(0),
      spreadToday: usd(0),
      paceSpent: usd(0),
    });
  });

  it('gives a refund of the same day back to the days left', () => {
    const entry = split('2026-03-10', 10_000, 50_000);
    const back = refund(chart, meta('2026-03-10'), {
      accountId: card,
      lines: [{ categoryId: home, amount: usd(20_000) }],
    });
    const figures = dailyFiguresOn(
      ledgerView([entry, back], {
        refundLinks: [{ refundId: back.id, purchaseId: entry.id }],
      }),
      today,
    );
    expect(figures).toMatchObject({
      spentToday: usd(10_000),
      spreadToday: usd(30_000),
      // (6,600 − 300) / 22
      todayAllowance: usd(28_636),
    });
  });

  it('leaves the daily number alone while a set-aside budget pays', () => {
    const budgets = withBudgets([budget('home', home, 30_000, 'set-aside')]);
    const before = dailyFiguresOn(ledgerView([], budgets), today);
    const inside = dailyFiguresOn(
      ledgerView([buy('2026-03-10', 30_000, true)], budgets),
      today,
    );
    expect(inside.todayAllowance).toEqual(before.todayAllowance);
    expect(inside.leftToday).toEqual(before.leftToday);
    // The 200.00 past the hold is spread.
    const past = dailyFiguresOn(
      ledgerView([buy('2026-03-10', 50_000, true)], budgets),
      today,
    );
    expect(past.leftToday).toEqual(past.todayAllowance);
    expect(past.todayAllowance).toEqual(usd(Math.floor(610_000 / 22)));
  });

  it('is apart from day-to-day spending, and in what the cycle cost so far', () => {
    const v = ledgerView([
      buy('2026-03-09', 50_000, true),
      buy('2026-03-10', 4_000, false, food),
    ]);
    const figures = dailyFiguresOn(v, today);
    const row = cycleDays(v, figures.cycle, today).days.find(
      (d) => d.date === today,
    );
    expect(figures.paceSpent).toEqual(usd(4_000));
    expect(row?.spent).toEqual(usd(4_000));
    expect(row?.cumulativeSpent).toEqual(usd(54_000));
    expect(row?.allowance).toEqual(figures.todayAllowance);
  });

  it('previews the allowance before and after', () => {
    const preview = coverPreview(
      ledgerView([]),
      today,
      buy('2026-03-10', 50_000, true),
    );
    expect(preview).toMatchObject({
      spread: usd(50_000),
      daysLeft: 22,
      allowance: {
        before: usd(30_000),
        after: usd(27_727),
        change: usd(-2_273),
      },
      leftToday: { before: usd(30_000), after: usd(27_727) },
    });
  });

  it('is refused on anything but spending', () => {
    expect(() =>
      commit(chart, {
        meta: meta('2026-03-10'),
        kind: 'transfer',
        postings: [
          { accountId: card, amount: usd(-100), spread: true },
          { accountId: card, amount: usd(100) },
        ],
      }),
    ).toThrow('Only spending can be spread');
  });
});

type Line = {
  offset: number;
  food: number;
  home: number;
  spread: boolean;
  undone: boolean;
};

describe('for any ledger', () => {
  it('spreading changes when spending counts, never how much there is', async () => {
    const line: fc.Arbitrary<Line> = fc.record({
      offset: fc.nat(9),
      food: fc.integer({ min: 1, max: 90_000 }),
      home: fc.integer({ min: 1, max: 90_000 }),
      spread: fc.boolean(),
      undone: fc.boolean(),
    });
    const budgets = fc.uniqueArray(
      fc.record({
        category: fc.constantFrom(food, home),
        amount: fc.integer({ min: 0, max: 150_000 }),
        mode: fc.constantFrom('daily' as const, 'set-aside' as const),
      }),
      { selector: (b) => b.category, maxLength: 2 },
    );
    const modes = fc.constantFrom<DailyMode>(
      'free',
      'pool-minus-bills',
      'daily-budgets',
    );
    await fc.assert(
      fc.property(
        fc.array(line, { maxLength: 8 }),
        budgets,
        modes,
        (lines, specs, dailyMode) => {
          const build = (flags: boolean) => {
            const ledger: Transaction[] = [];
            lines.forEach((l, i) => {
              const id = transactionId(`e${String(i)}`);
              const at = `2026-04-01T00:00:0${String(i)}.000Z`;
              ledger.push(
                expense(
                  chart,
                  {
                    id,
                    occurredOn: addDays(day('2026-03-01'), l.offset),
                    createdAt: at,
                  },
                  {
                    accountId: card,
                    amount: usd(l.food + l.home),
                    lines: [
                      { categoryId: food, amount: usd(l.food) },
                      {
                        categoryId: home,
                        amount: usd(l.home),
                        spread: flags && l.spread,
                      },
                    ],
                  },
                ),
              );
              if (!l.undone) return;
              ledger.push(
                reverse(chart, ledger, id, {
                  id: transactionId(`u${String(i)}`),
                  createdAt: at,
                }),
              );
            });
            return ledgerView(ledger, {
              ...withBudgets(
                specs.map((s, i) =>
                  budget(`b${String(i)}`, s.category, s.amount, s.mode),
                ),
              ),
              settings: settings({
                startedOn: day('2026-03-01'),
                dailyMode,
              }),
            });
          };
          const plain = build(false);
          const spread = build(true);
          const a = dailyFiguresOn(plain, today);
          const b = dailyFiguresOn(spread, today);
          expect(b.available).toEqual(a.available);
          expect(b.free).toEqual(a.free);
          expect(b.held).toEqual(a.held);
          expect(b.cycleSpent).toEqual(a.cycleSpent);
          expect(budgetFold(spread, today)?.lines).toEqual(
            budgetFold(plain, today)?.lines,
          );
          // What is taken out of today and out of pace is what is spread.
          expect(b.spentToday.amountMinor + b.spreadToday.amountMinor).toBe(
            a.spentToday.amountMinor,
          );
          expect(b.paceSpent.amountMinor + b.cycleSpread.amountMinor).toBe(
            a.paceSpent.amountMinor,
          );
          expect(b.startOfDay.amountMinor - b.dailySpentToday.amountMinor).toBe(
            b.dailyBase.amountMinor,
          );
          // From the next day on the daily number is the same either way.
          const next = addDays(today, 1);
          expect(dailyFiguresOn(spread, next).todayAllowance).toEqual(
            dailyFiguresOn(plain, next).todayAllowance,
          );
          expect(b.liveDaily).toEqual(a.liveDaily);
        },
      ),
    );
  });
});
