import * as fc from 'fast-check';
import { localDate, money } from '@allotr/shared';
import { describe, expect, it } from 'vitest';
import {
  barFraction,
  cycleDays,
  isoWeek,
  yesterdayChange,
  phonePoolRows,
  phonePoolsStack,
  poolGrid,
} from './summary-math.ts';

describe('barFraction', () => {
  it('is the share of the whole', () => {
    expect(barFraction(2500, 10000)).toBe(0.25);
  });
  it('is empty when nothing is left or there is no allowance', () => {
    expect(barFraction(0, 10000)).toBe(0);
    expect(barFraction(-300, 10000)).toBe(0);
    expect(barFraction(500, 0)).toBe(0);
  });
  it('never passes full', () => {
    expect(barFraction(12000, 10000)).toBe(1);
  });
});

describe('isoWeek', () => {
  it('numbers weeks from the one holding the first Thursday', () => {
    expect(isoWeek(localDate('2026-10-09'))).toBe(41);
    expect(isoWeek(localDate('2026-01-01'))).toBe(1);
  });
  it('puts early January in the last week of the year before', () => {
    expect(isoWeek(localDate('2027-01-01'))).toBe(53);
    expect(isoWeek(localDate('2021-01-03'))).toBe(53);
  });
  it('puts late December in week 1 of the next year', () => {
    expect(isoWeek(localDate('2024-12-30'))).toBe(1);
  });
});

describe('cycleDays', () => {
  it('counts today from 1 and the cycle up to the day before payday', () => {
    expect(
      cycleDays(
        localDate('2026-09-25'),
        localDate('2026-10-09'),
        localDate('2026-10-23'),
      ),
    ).toEqual({ day: 15, length: 28 });
  });
  it('stays within the cycle when payday is overdue', () => {
    expect(
      cycleDays(
        localDate('2026-09-25'),
        localDate('2026-10-30'),
        localDate('2026-10-23'),
      ),
    ).toEqual({ day: 28, length: 28 });
  });
});

describe('yesterdayChange', () => {
  it('drops the sign and keeps the direction', () => {
    expect(yesterdayChange(money(2000, 'USD'))).toEqual({
      up: true,
      amount: money(2000, 'USD'),
    });
    expect(yesterdayChange(money(-350, 'USD'))).toEqual({
      up: false,
      amount: money(350, 'USD'),
    });
  });

  it('says nothing without a comparison or a change', () => {
    expect(yesterdayChange(null)).toBeNull();
    expect(yesterdayChange(money(0, 'USD'))).toBeNull();
  });
});

describe('phonePoolRows', () => {
  it('pairs short amounts and gives the rest a row', () => {
    const [short, long] = ['$1,045.20', '$1,235,888.40'];
    expect(phonePoolRows([short, short])).toEqual([false, false]);
    expect(phonePoolRows([short, short, short])).toEqual([false, false, true]);
    expect(phonePoolRows([long, short, short])).toEqual([true, false, false]);
    expect(phonePoolRows([short, long, short])).toEqual([true, true, true]);
    expect(phonePoolRows([])).toEqual([]);
  });
});

describe('phonePoolsStack', () => {
  const pools = (count: number, amount = '$1,045.20') =>
    Array.from({ length: count }, () => amount);

  it.each([360 / 8, Math.floor(390 / 8), Math.floor(430 / 8)])(
    'puts three or four pools in one row %d cubes wide',
    (width) => {
      expect(phonePoolsStack(pools(3), width)).toBe(true);
      expect(phonePoolsStack(pools(4), width)).toBe(true);
    },
  );
  it('leaves one or two pools on a line, and lets five wrap', () => {
    for (const count of [0, 1, 2, 5, 6])
      expect(phonePoolsStack(pools(count), 48)).toBe(false);
  });
  it('wraps rather than cut an amount', () => {
    expect(phonePoolsStack(pools(3, '$1,235,888.40'), 48)).toBe(true);
    expect(phonePoolsStack(pools(4, '$1,235,888.40'), 48)).toBe(false);
    expect(phonePoolsStack(['$5.00', '$5.00', '$123,235,888.40'], 48)).toBe(
      false,
    );
  });
});

describe('poolGrid', () => {
  it.each([
    [0, 30, { rows: 1, columns: 1, shown: 0 }],
    [2, 30, { rows: 2, columns: 1, shown: 2 }],
    [4, 50, { rows: 2, columns: 2, shown: 4 }],
    [6, 50, { rows: 3, columns: 2, shown: 6 }],
    [4, 30, { rows: 3, columns: 1, shown: 2 }],
    [9, 50, { rows: 3, columns: 2, shown: 5 }],
  ])('%i pools in %i cubes', (count, width, grid) => {
    expect(poolGrid(count, width)).toEqual(grid);
  });

  it('leaves a cell for the link to the rest', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 40 }),
        fc.integer({ min: 0, max: 200 }),
        (count, width) => {
          const { rows, columns, shown } = poolGrid(count, width);
          const used = shown === count ? shown : shown + 1;
          expect(used).toBeLessThanOrEqual(rows * columns);
          expect(shown).toBeLessThanOrEqual(count);
        },
      ),
    );
  });
});
