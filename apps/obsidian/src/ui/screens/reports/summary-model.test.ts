import { localDate, money as sharedMoney } from '@allotr/shared';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type {
  BudgetView,
  CategorySummaryView,
  CategoryView,
  CycleDayView,
  CycleSummaryView,
  Money,
} from '@allotr/shared';
import {
  budgetsByCategory,
  categoryRows,
  cycleDayFigures,
  cycleOf,
  dayChart,
  fractionOf,
  outsideRows,
  reportParams,
  shareSegments,
  statFigures,
  visibleRows,
} from './summary-model.ts';
import { cycleView } from '../dashboard/tiles/this-cycle-model.ts';

const money = (amountMinor: number, currency = 'USD'): Money =>
  sharedMoney(amountMinor, currency);

function category(id: string, parentId: string | null): CategoryView {
  return {
    id,
    name: id,
    kind: 'expense',
    parentId,
    isPaycheck: false,
    incomeClass: 'earned',
    spread: null,
    position: 0,
    colour: null,
    icon: null,
    mergedIntoId: null,
  };
}

const categories = [
  category('food', null),
  category('pantry', 'food'),
  category('takeaway', 'food'),
  category('rent', null),
];

const summary = (
  spending: CategorySummaryView['spending'],
  totals: number[] = [1000],
): CategorySummaryView =>
  ({
    period: 'cycle',
    from: '2026-10-01',
    to: '2026-10-31',
    spending,
    income: [],
    missingRates: [],
    series: {
      periods: totals.map(() => ({ from: '2026-10-01', to: '2026-10-31' })),
      groups: [],
      totals: totals.map((n) => money(n)),
      missingRates: [],
    },
  }) as unknown as CategorySummaryView;

describe('reportParams', () => {
  it('maps each period to a report query', () => {
    expect(reportParams('cycle', {})).toEqual({ period: 'cycle' });
    expect(reportParams('month', {})).toEqual({ period: 'month' });
    expect(
      reportParams('last-cycle', {
        from: localDate('2026-09-01'),
        to: localDate('2026-09-30'),
      }),
    ).toEqual({ period: 'cycle', cycle: '2026-09-01' });
    expect(
      reportParams('last-month', {
        from: localDate('2026-09-01'),
        to: localDate('2026-09-30'),
      }),
    ).toEqual({ period: 'month', month: '2026-09' });
  });

  it('has no query for a last cycle that does not exist', () => {
    expect(reportParams('last-cycle', null)).toBeNull();
    expect(reportParams('last-month', null)).toBeNull();
  });
});

describe('cycleOf and statFigures', () => {
  const cycle = (openedOn: string) =>
    ({
      openedOn,
      spending: money(500),
      income: money(2000),
      otherInflows: money(150),
      outsideSpending: money(60),
      savingsNetChange: money(300),
    }) as unknown as CycleSummaryView;
  const list = [cycle('2026-10-01'), cycle('2026-09-01')];

  it('picks the open or the previous cycle, and none for months', () => {
    expect(cycleOf('cycle', list)?.openedOn).toBe('2026-10-01');
    expect(cycleOf('last-cycle', list)?.openedOn).toBe('2026-09-01');
    expect(cycleOf('month', list)).toBeNull();
    expect(cycleOf('last-cycle', [cycle('2026-10-01')])).toBeNull();
  });

  const report = {
    spendingTotal: money(900),
    incomeTotal: money(4000),
    otherInflowsTotal: money(250),
    outsideSpendingTotal: money(80),
    saved: money(700),
    dailyAverage: money(30),
    missingRates: ['EUR'],
  } as unknown as CategorySummaryView;

  it('reads cycle figures as sent, and a month from the report', () => {
    expect(statFigures(list[0] ?? null, report)).toEqual({
      spent: money(500),
      income: money(2000),
      otherInflows: money(150),
      outside: money(60),
      saved: money(300),
      average: money(30),
      missingRates: ['EUR'],
    });
    expect(statFigures(null, report)).toEqual({
      spent: money(900),
      income: money(4000),
      otherInflows: money(250),
      outside: money(80),
      saved: money(700),
      average: money(30),
      missingRates: ['EUR'],
    });
  });
});

describe('fractionOf', () => {
  it('stays within 0..1', async () => {
    await fc.assert(
      fc.property(fc.integer(), fc.integer(), (part, whole) => {
        const f = fractionOf(part, whole);
        expect(f).toBeGreaterThanOrEqual(0);
        expect(f).toBeLessThanOrEqual(1);
      }),
    );
  });

  it('is monotone in the part', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 1_000_000 }),
        fc.integer({ min: 0, max: 1_000_000 }),
        fc.integer({ min: 1, max: 1_000_000 }),
        (a, b, whole) => {
          const [lo, hi] = a <= b ? [a, b] : [b, a];
          expect(fractionOf(lo, whole)).toBeLessThanOrEqual(
            fractionOf(hi, whole),
          );
        },
      ),
    );
  });

  it('is empty for nothing or no whole', () => {
    expect(fractionOf(5, 0)).toBe(0);
    expect(fractionOf(0, 5)).toBe(0);
    expect(fractionOf(-1, 5)).toBe(0);
  });
});

describe('categoryRows', () => {
  const spending: CategorySummaryView['spending'] = [
    {
      categoryId: 'food',
      amount: money(700),
      shareBp: 7000,
      children: [
        { categoryId: 'pantry', amount: money(400), shareBp: 4000 },
        { categoryId: 'takeaway', amount: money(200), shareBp: 2000 },
        { categoryId: 'food', amount: money(100), shareBp: 1000 },
      ],
    },
    { categoryId: 'rent', amount: money(300), shareBp: 3000, children: [] },
    { categoryId: null, amount: money(0), shareBp: 0, children: [] },
  ];

  it('lists parents, children and flat rows in the server order', () => {
    const rows = categoryRows(
      summary(spending),
      money(1000),
      categories,
      new Map(),
    );
    expect(rows.map((r) => [r.key, r.role])).toEqual([
      ['food', 'parent'],
      ['food/pantry', 'child'],
      ['food/takeaway', 'child'],
      ['food/food', 'last-child'],
      ['rent', 'flat'],
      ['none', 'flat'],
    ]);
    expect(rows[0]?.fraction).toBeCloseTo(0.7);
    expect(rows[3]?.name).toBe('food itself');
    // The printed share is the server's.
    expect(rows.map((r) => r.shareBp)).toEqual([
      7000, 4000, 2000, 1000, 3000, 0,
    ]);
  });

  it('treats a group whose only child is itself as flat', () => {
    const rows = categoryRows(
      summary([
        {
          categoryId: 'rent',
          amount: money(300),
          shareBp: 10000,
          children: [
            { categoryId: 'rent', amount: money(300), shareBp: 10000 },
          ],
        },
      ]),
      money(300),
      categories,
      new Map(),
    );
    expect(rows.map((r) => r.role)).toEqual(['flat']);
  });

  it('flags a category over its budget and ignores other currencies', () => {
    const rows = categoryRows(
      summary(spending),
      money(1000),
      categories,
      new Map([
        ['food', money(600)],
        ['rent', money(300, 'EUR')],
      ]),
    );
    expect(rows.find((r) => r.key === 'food')?.over).toBe(true);
    expect(rows.find((r) => r.key === 'rent')?.over).toBe(false);
    expect(rows.find((r) => r.key === 'rent')?.budget).toEqual(
      money(300, 'EUR'),
    );
  });

  it('folds children away and builds the share bar from top levels', () => {
    const rows = categoryRows(
      summary(spending),
      money(1000),
      categories,
      new Map(),
    );
    expect(visibleRows(rows, new Set(['food'])).map((r) => r.key)).toEqual([
      'food',
      'rent',
      'none',
    ]);
    expect(shareSegments(rows).map((s) => s.id)).toEqual(['food', 'rent']);
  });
});

describe('budgetsByCategory', () => {
  const budgets = [
    { target: { kind: 'category', categoryId: 'food' }, planned: money(600) },
    { target: { kind: 'buffer' }, planned: money(50) },
  ] as BudgetView[];

  it('only lines up with the current period of the same rule', () => {
    expect(
      budgetsByCategory(budgets, [], 'cycle', 'cycle').get('food'),
    ).toEqual(money(600));
    expect(budgetsByCategory(budgets, [], 'cycle', 'month').size).toBe(0);
    expect(budgetsByCategory(budgets, [], 'last-cycle', 'cycle').size).toBe(0);
    expect(budgetsByCategory(budgets, [], 'month', 'month').size).toBe(1);
  });

  it('takes the server total for a parent', () => {
    const parents = [{ categoryId: 'home', planned: money(900) }];
    expect(
      budgetsByCategory(budgets, parents, 'cycle', 'cycle').get('home'),
    ).toEqual(money(900));
  });
});

describe('dayChart', () => {
  const day = (
    date: string,
    spent: number | null,
    allowance: number | null,
  ): CycleDayView => ({
    date: localDate(date),
    spent: spent === null ? null : money(spent),
    cumulativeSpent: null,
    pace: money(0),
    dailyPace: money(400),
    availableEnd: null,
    allowance: allowance === null ? null : money(allowance),
    forecast: null,
    forecastLow: null,
    forecastHigh: null,
  });

  it('marks days over the even pace, as the Dashboard counts them', () => {
    // An even pace of $4.00 a day; the second day's own allowance is lower
    // than what it spent, which does not count.
    const days = [
      { ...day('2026-10-01', 500, 600), pace: money(400) },
      { ...day('2026-10-02', 100, 50), pace: money(800) },
      { ...day('2026-10-03', null, null), pace: money(1200) },
    ];
    const chart = dayChart(cycleDayFigures(days), 'en');
    expect(chart.overCount).toBe(1);
    expect(chart.overCount).toBe(cycleView(days).daysOver);
    expect(chart.spentCount).toBe(2);
    // The day ahead is drawn, without a value.
    expect(chart.days.map((d) => d.value)).toEqual([500, 100, null]);
    expect(chart.days.map((d) => d.over)).toEqual([true, false, false]);
    expect(chart.days.map((d) => d.day)).toEqual([1, 2, 3]);
    expect(chart.days.map((d) => d.reading)).toEqual([
      'oct 01 · $5.00 · over',
      'oct 02 · $1.00',
      'oct 03 · still ahead',
    ]);
    expect(chart.rows).toHaveLength(2);
  });

  it('draws nothing for no days', () => {
    expect(dayChart([], 'en').days).toEqual([]);
  });
});

describe('outsideRows', () => {
  it('names the categories paid with outside money, as the server sends them', () => {
    const summary = {
      outsideSpending: [
        { categoryId: 'shopping', amount: money(39830) },
        { categoryId: null, amount: money(100) },
      ],
    } as unknown as CategorySummaryView;
    const categories = [
      { id: 'shopping', name: 'Shopping' },
    ] as unknown as CategoryView[];
    expect(outsideRows(summary, categories)).toEqual([
      { key: 'shopping', name: 'Shopping', amount: money(39830) },
      { key: 'none', name: 'No category', amount: money(100) },
    ]);
  });
});
