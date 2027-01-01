import { localDate, money, type CycleDayView } from '@allotr/shared';
import { describe, expect, it } from 'vitest';
import {
  coverUsedItems,
  cycleTicks,
  cycleView,
  dailyPace,
  figureRows,
  figuresAside,
  isOver,
  paceFigure,
} from './this-cycle-model.ts';

const usd = (amountMinor: number) => money(amountMinor, 'USD');

function day(
  n: number,
  spent: number | null,
  cumulative: number | null,
  pace: number,
  allowance: number | null = 1000,
): CycleDayView {
  return {
    date: localDate(`2026-03-${String(n).padStart(2, '0')}`),
    spent: spent === null ? null : usd(spent),
    cumulativeSpent: cumulative === null ? null : usd(cumulative),
    pace: usd(pace),
    dailyPace: usd(1000),
    availableEnd: null,
    allowance: allowance === null ? null : usd(allowance),
    forecast: null,
    forecastLow: null,
    forecastHigh: null,
  };
}

const days = [
  day(1, 1500, 1500, 1000),
  day(2, 500, 2000, 2000),
  day(3, 200, 2200, 3000),
  day(4, null, null, 4000, null),
];

describe('isOver', () => {
  it('holds a day against the even pace of one day', () => {
    expect(dailyPace(days)).toEqual(usd(1000));
    expect(days.map((d) => isOver(d))).toEqual([true, false, false, false]);
    expect(cycleView(days).daysOver).toBe(1);
  });

  it('holds each day against its own pace, and draws the line at today’s', () => {
    const [first, second, third] = days;
    if (!first || !second || !third) throw new Error('days');
    // A purchase spread on the third day lowers the pace from there on.
    const lowered = [first, second, { ...third, dailyPace: usd(150) }];
    expect(lowered.map(isOver)).toEqual([true, false, true]);
    expect(dailyPace(lowered)).toEqual(usd(150));
  });

  it('takes the line as zero when there is less than nothing to spend', () => {
    expect(isOver({ spent: usd(1), dailyPace: usd(-500) })).toBe(true);
    expect(isOver({ spent: usd(0), dailyPace: usd(-500) })).toBe(false);
    expect(isOver({ spent: usd(-20), dailyPace: usd(-500) })).toBe(false);
  });

  it('knows nothing over without days or spending', () => {
    expect(dailyPace([])).toBeNull();
    expect(isOver({ spent: null, dailyPace: usd(5) })).toBe(false);
  });
});

describe('figureRows', () => {
  it('wraps what does not fit', () => {
    expect(figureRows([10, 10, 10], 40)).toBe(1);
    expect(figureRows([10, 10, 10], 37)).toBe(2);
    expect(figureRows([50, 50], 20)).toBe(2);
    expect(figureRows([], 20)).toBe(0);
  });
});

describe('figuresAside', () => {
  const rows = { beside: 26, above: 20 };

  it('puts them beside the days of a phone, where days cannot widen', () => {
    expect(figuresAside([11, 11, 9, 10], 30, 42, rows)).toBe(12);
    expect(figuresAside([11, 11, 9, 10], 30, 45, rows)).toBe(12);
  });

  it('puts them above when that makes the days wider', () => {
    expect(figuresAside([11, 11, 9, 10], 30, 97, rows)).toBe(0);
  });

  it('puts them above when they are too wide or too many', () => {
    expect(figuresAside([20, 11, 9, 10], 30, 45, rows)).toBe(0);
    expect(figuresAside([9, 9, 9, 9, 9], 30, 45, rows)).toBe(0);
  });
});

describe('cycleView', () => {
  it('reads today from the last day with figures', () => {
    const view = cycleView(days);
    expect(view.todayIndex).toBe(2);
    expect(view.day).toBe(3);
    expect(view.length).toBe(4);
    expect(view.spent).toEqual(usd(2200));
    expect(view.pace).toEqual(usd(3000));
  });

  it('plots only days with figures and spans the pace over the cycle', () => {
    const view = cycleView(days);
    expect(view.spentPoints).toEqual([
      { x: 0, y: 1500 },
      { x: 1, y: 2000 },
      { x: 2, y: 2200 },
    ]);
    expect(view.reference).toEqual([
      { x: 0, y: 1000 },
      { x: 1, y: 2000 },
      { x: 2, y: 3000 },
      { x: 3, y: 4000 },
    ]);
  });

  it('plots the server forecast from today to the last day', () => {
    const withForecast = days.map((d, i) => ({
      ...d,
      forecast: i < 2 ? null : usd(2200 + (i - 2) * 300),
    }));
    expect(cycleView(withForecast).forecastPoints).toEqual([
      { x: 2, y: 2200 },
      { x: 3, y: 2500 },
    ]);
    expect(cycleView(days).forecastPoints).toEqual([]);
  });

  it('carries the server 80% range on the forecast days', () => {
    const withRange = days.map((d, i) => ({
      ...d,
      forecastLow: i < 2 ? null : usd(2200 + (i - 2) * 200),
      forecastHigh: i < 2 ? null : usd(2200 + (i - 2) * 400),
    }));
    expect(cycleView(withRange).forecastBand).toEqual([
      { x: 2, low: 2200, high: 2200 },
      { x: 3, low: 2400, high: 2600 },
    ]);
    expect(cycleView(days).forecastBand).toEqual([]);
  });

  it('copes with an empty cycle', () => {
    const view = cycleView([]);
    expect(view.reference).toBeNull();
    expect(view.todayIndex).toBe(-1);
    expect(view.spent).toBeNull();
  });
});

describe('cycleTicks', () => {
  const at = (length: number, today: number) =>
    cycleTicks(length, today).map((t) => (t.today ? 'today' : t.index));

  it('marks weeks, today and the last day', () => {
    expect(at(28, 14)).toEqual([0, 7, 'today', 21, 27]);
  });
  it('drops a weekly tick too close to today or the end', () => {
    expect(at(30, 16)).toEqual([0, 7, 'today', 21, 29]);
    expect(at(26, 10)).toEqual([0, 'today', 14, 21, 25]);
  });
  it('lets today replace a first or last day next to it', () => {
    expect(at(28, 1)).toEqual(['today', 7, 14, 21, 27]);
    expect(at(28, 26)).toEqual([0, 7, 14, 21, 'today']);
    expect(at(28, 0)).toEqual(['today', 7, 14, 21, 27]);
  });
  it('has no today tick before the series has figures', () => {
    expect(at(10, -1)).toEqual([0, 9]);
    expect(at(15, -1)).toEqual([0, 7, 14]);
    expect(at(0, -1)).toEqual([]);
  });
});

describe('paceFigure', () => {
  it('says under pace for a positive difference, with the amount unsigned', () => {
    expect(paceFigure(usd(8061))).toEqual({
      status: 'under',
      amount: usd(8061),
    });
  });

  it('says over pace for a negative difference', () => {
    expect(paceFigure(usd(-1250))).toEqual({
      status: 'over',
      amount: usd(1250),
    });
  });

  it('says on pace at zero and keeps the currency', () => {
    expect(paceFigure(money(0, 'JPY'))).toEqual({
      status: 'on',
      amount: money(0, 'JPY'),
    });
  });
});

describe('coverUsedItems', () => {
  it('lists each source that covered a budget, in budget order', () => {
    expect(
      coverUsedItems([
        {
          name: 'Fun',
          coverUsed: [{ source: 'b1', name: 'Buffer', amount: usd(1000) }],
        },
        { name: 'Food', coverUsed: [] },
        {
          name: 'Travel',
          coverUsed: [
            { source: 'free', name: 'Free money', amount: usd(250) },
            { source: 'b1', name: 'Buffer', amount: usd(300) },
          ],
        },
      ]),
    ).toEqual([
      { budget: 'Fun', source: 'Buffer', amount: usd(1000) },
      { budget: 'Travel', source: 'Free money', amount: usd(250) },
      { budget: 'Travel', source: 'Buffer', amount: usd(300) },
    ]);
  });

  it('is empty when nothing was covered', () => {
    expect(coverUsedItems([{ name: 'Food', coverUsed: [] }])).toEqual([]);
  });
});
