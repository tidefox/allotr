import { localDate, money, type CalendarDayView } from '@allotr/shared';
import { describe, expect, it } from 'vitest';
import { dayMarks, dayShare } from './calendar-grid.tsx';

const base = {
  date: localDate('2026-10-09'),
  spent: null,
  heat: null,
  outsideSpent: null,
  bills: [],
  payday: false,
  ious: [],
} as unknown as CalendarDayView;

describe('dayShare', () => {
  const day = (amountMinor: number) => ({
    ...base,
    spent: money(amountMinor, 'USD'),
  });

  it('measures a day against the busiest one', () => {
    const days = [day(5000), day(20_000), day(0)];
    expect(days.map((d) => dayShare(d.spent, days))).toEqual([0.25, 1, 0]);
  });

  it('has no share for a day still ahead, and none over 1 or under 0', () => {
    expect(dayShare(null, [base])).toBeNull();
    expect(dayShare(money(0, 'USD'), [day(0)])).toBe(0);
    expect(dayShare(money(-300, 'USD'), [day(500)])).toBe(0);
  });
});

describe('dayMarks', () => {
  it('lists b, i and $ in that order', () => {
    expect(dayMarks(base)).toEqual([]);
    const busy = {
      ...base,
      bills: [{}],
      ious: [{}],
      payday: true,
    } as unknown as CalendarDayView;
    expect(dayMarks(busy)).toEqual(['b', 'i', '$']);
  });

  it('marks outside-funded spending with o, only when there was some', () => {
    const outside = (amountMinor: number) =>
      ({
        ...base,
        outsideSpent: { amountMinor, currency: 'USD' },
      }) as unknown as CalendarDayView;
    expect(dayMarks(outside(0))).toEqual([]);
    expect(dayMarks(outside(398300))).toEqual(['o']);
  });
});
