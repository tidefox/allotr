import { addDays, currencyCode, money } from '@allotr/shared';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { food } from '../ledger/testing.ts';
import { categoryId } from '../ledger/types.ts';
import {
  averageOf,
  categorySeries,
  changeBp,
  cyclePeriods,
  monthPeriods,
} from './category-series.ts';
import { categoryTotalsBetween, rollUpCategories } from './category-summary.ts';
import { cyclesOf } from './cycles.ts';
import { day, paycheck, spend, view } from './testing.ts';

const usd = (amountMinor: number) => money(amountMinor, 'USD');
const fun = categoryId('fun');
const groceries = categoryId('groceries');
const parents = new Map([[groceries, food]]);

describe('monthPeriods', () => {
  it('lists calendar months oldest first, across a year end and leap day', () => {
    expect(monthPeriods('2028-01', 3)).toEqual([
      { from: '2027-11-01', to: '2027-11-30' },
      { from: '2027-12-01', to: '2027-12-31' },
      { from: '2028-01-01', to: '2028-01-31' },
    ]);
    expect(monthPeriods('2028-03', 2)[0]).toEqual({
      from: '2028-02-01',
      to: '2028-02-29',
    });
  });
});

describe('cyclePeriods', () => {
  const ledger = [
    paycheck('2026-03-01', 300000),
    paycheck('2026-04-01', 300000),
    paycheck('2026-05-01', 300000),
  ];
  const today = day('2026-05-10');
  const cycles = cyclesOf(view(ledger), today);

  it('ends the open cycle today and closed ones the day the next opened', () => {
    const periods = cyclePeriods(
      ledger,
      cycles,
      cycles.at(-1)?.openedOn ?? today,
      2,
      today,
    );
    expect(periods).toMatchObject([
      { from: '2026-04-01', to: '2026-05-01' },
      { from: '2026-05-01', to: '2026-05-10' },
    ]);
  });

  it('returns fewer when history is short and nothing for an unknown cycle', () => {
    expect(
      cyclePeriods(ledger, cycles, cycles[0]?.openedOn ?? today, 5, today),
    ).toHaveLength(1);
    expect(cyclePeriods(ledger, cycles, day('2020-01-01'), 3, today)).toEqual(
      [],
    );
  });
});

describe('categorySeries', () => {
  const ledger = [
    paycheck('2026-03-01', 300000),
    spend('2026-03-03', 4000, groceries),
    spend('2026-03-04', 1000, food),
    spend('2026-03-20', 6000, fun),
    spend('2026-04-02', 2500, fun),
    paycheck('2026-04-01', 300000),
  ];

  it('gives one point per period with zeros, parents including children', () => {
    const series = categorySeries(
      view(ledger),
      monthPeriods('2026-04', 3),
      parents,
    );
    expect(series.groups).toEqual([
      {
        categoryId: fun,
        points: [usd(0), usd(6000), usd(2500)],
        average: usd(2833),
        // (2 500 - 2 833) / 2 833, truncated toward zero.
        changeBp: -1175,
      },
      {
        categoryId: food,
        points: [usd(0), usd(5000), usd(0)],
        average: usd(1666),
        changeBp: -10000,
      },
    ]);
    expect(series.totals).toEqual([usd(0), usd(11000), usd(2500)]);
    // 13 500 over 3 periods, zero periods and all.
    expect(series.totalAverage).toEqual(usd(4500));
  });

  it('property: points match the single-period summary and add up', async () => {
    const entry = fc.record({
      offset: fc.integer({ min: 0, max: 120 }),
      amount: fc.integer({ min: 1, max: 100_000 }),
      category: fc.constantFrom(food, fun, groceries),
    });
    await fc.assert(
      fc.property(fc.array(entry, { maxLength: 30 }), (entries) => {
        const start = day('2026-02-18');
        const ledger = [
          paycheck('2026-03-01', 300000),
          paycheck('2026-04-01', 300000),
          ...entries.map((e) =>
            spend(addDays(start, e.offset), e.amount, e.category),
          ),
        ];
        const today = addDays(start, 120);
        const v = view(ledger);
        const cycles = cyclesOf(v, today);
        const open = cycles.at(-1)?.openedOn ?? today;
        const periods = cyclePeriods(
          ledger,
          cycles,
          open,
          cycles.length,
          today,
        );
        // Ordered; a closed cycle's last day is the day the next one opened.
        periods.forEach((p, i) => {
          expect(p.from <= p.to).toBe(true);
          const next = periods[i + 1];
          if (next !== undefined) expect(p.to).toBe(next.from);
        });
        const series = categorySeries(v, periods, parents);
        series.periods.forEach((period, i) => {
          const single = rollUpCategories(
            categoryTotalsBetween(v, period, 'expenses').totals,
            parents,
          );
          const total = single.reduce(
            (acc, g) => acc + g.amount.amountMinor,
            0,
          );
          expect(series.totals[i]?.amountMinor).toBe(total);
          for (const g of single) {
            const found = series.groups.find(
              (s) => s.categoryId === g.categoryId,
            );
            expect(found?.points[i]).toEqual(g.amount);
          }
        });
        for (const g of series.groups) {
          expect(g.points).toHaveLength(periods.length);
          expect(g.average).toEqual(averageOf(g.points, currencyCode('USD')));
        }
        expect(series.totalAverage).toEqual(
          averageOf(series.totals, currencyCode('USD')),
        );
      }),
    );
  });
});

describe('averageOf', () => {
  const USD = currencyCode('USD');
  const JPY = currencyCode('JPY');
  const KWD = currencyCode('KWD');

  it('rounds down, counts zero periods and is zero with no points', () => {
    expect(averageOf([usd(100), usd(0), usd(1)], USD)).toEqual(usd(33));
    expect(averageOf([usd(-1), usd(0)], USD)).toEqual(usd(-1));
    expect(averageOf([], USD)).toEqual(usd(0));
  });

  it('keeps whole minor units in 0 and 3 digit currencies', () => {
    expect(averageOf([money(5, JPY), money(0, JPY)], JPY)).toEqual(
      money(2, JPY),
    );
    expect(averageOf([money(2_001, KWD), money(0, KWD)], KWD)).toEqual(
      money(1_000, KWD),
    );
  });

  it('property: stays between the smallest and largest point, and rounds down', async () => {
    await fc.assert(
      fc.property(
        fc.array(fc.integer({ min: -1_000_000, max: 1_000_000 }), {
          minLength: 1,
          maxLength: 24,
        }),
        (values) => {
          const avg = averageOf(
            values.map((v) => usd(v)),
            USD,
          ).amountMinor;
          const sum = values.reduce((a, b) => a + b, 0);
          expect(avg).toBeGreaterThanOrEqual(Math.min(...values));
          expect(avg).toBeLessThanOrEqual(Math.max(...values));
          expect(avg * values.length).toBeLessThanOrEqual(sum);
          expect((avg + 1) * values.length).toBeGreaterThan(sum);
        },
      ),
    );
  });
});

describe('changeBp', () => {
  it('is signed, truncated toward zero and against the floored average', () => {
    expect(changeBp(usd(112), usd(100))).toBe(1200);
    expect(changeBp(usd(88), usd(100))).toBe(-1200);
    expect(changeBp(usd(87_600), usd(100_000))).toBe(-1240);
    expect(changeBp(usd(3), usd(7))).toBe(-5714);
    expect(changeBp(usd(100), usd(100))).toBe(0);
    expect(changeBp(usd(-50), usd(100))).toBe(-15000);
  });

  it('is null without a positive average', () => {
    expect(changeBp(usd(10), usd(0))).toBeNull();
    expect(changeBp(usd(10), usd(-5))).toBeNull();
  });

  it('property: its sign follows the comparison with the average', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: -1_000_000, max: 1_000_000 }),
        fc.integer({ min: 1, max: 1_000_000 }),
        (current, average) => {
          const bp = changeBp(usd(current), usd(average));
          expect(bp).not.toBeNull();
          if (current > average) expect(bp).toBeGreaterThanOrEqual(0);
          if (current < average) expect(bp).toBeLessThanOrEqual(0);
          if (current === average) expect(bp).toBe(0);
        },
      ),
    );
  });
});

describe('categorySeries changeBp', () => {
  it('is null for a single period', () => {
    const series = categorySeries(
      view([spend('2026-04-02', 2500, fun)]),
      monthPeriods('2026-04', 1),
      new Map(),
    );
    expect(series.groups[0]?.changeBp).toBeNull();
  });
});
