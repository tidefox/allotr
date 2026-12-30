import { describe, expect, it } from 'vitest';
import {
  changeSchedule,
  monthlyOn,
  nextOpenDue,
  plainMonthlyDay,
  scheduleDates,
  startSchedule,
  type Rhythm,
} from './schedule.ts';
import { day } from './testing.ts';

// Bill schedules (docs/domain.md "Bill schedules"). Made-up dates.

const window = (from: string, to: string) => ({ from: day(from), to: day(to) });
const monthly = (on: number): Rhythm => ({ unit: 'month', every: 1, day: on });
const weekly = (anchor: string, every = 1): Rhythm => ({
  unit: 'week',
  every,
  anchor: day(anchor),
});

describe('scheduleDates', () => {
  it('steps weeks exactly from the first date', () => {
    const s = startSchedule(weekly('2026-01-02', 2), day('2026-01-02'));
    expect(scheduleDates(s, window('2025-01-01', '2026-02-15'))).toEqual([
      '2026-01-02',
      '2026-01-16',
      '2026-01-30',
      '2026-02-13',
    ]);
  });

  it('keeps the wanted day of the month without drifting', () => {
    const s = startSchedule(monthly(31), day('2026-01-31'));
    expect(scheduleDates(s, window('2026-01-01', '2026-05-01'))).toEqual([
      '2026-01-31',
      '2026-02-28',
      '2026-03-31',
      '2026-04-30',
    ]);
  });

  it('gives 28 February in common years for a 29 February', () => {
    const s = startSchedule(
      { unit: 'year', every: 1, day: 29, anchor: day('2028-02-29') },
      day('2028-02-29'),
    );
    expect(scheduleDates(s, window('2028-01-01', '2033-01-01'))).toEqual([
      '2028-02-29',
      '2029-02-28',
      '2030-02-28',
      '2031-02-28',
      '2032-02-29',
    ]);
  });

  it('falls only in its own months when not every month', () => {
    const s = startSchedule(
      { unit: 'month', every: 3, day: 15, anchor: day('2026-02-15') },
      day('2026-02-15'),
    );
    expect(scheduleDates(s, window('2026-01-01', '2026-12-31'))).toEqual([
      '2026-02-15',
      '2026-05-15',
      '2026-08-15',
      '2026-11-15',
    ]);
  });
});

describe('changeSchedule', () => {
  const rent = monthlyOn(5);
  const dates = (s: ReturnType<typeof monthlyOn>) =>
    scheduleDates(s, window('2026-01-01', '2026-04-01'));

  it('keeps a due date already passed and starts next month', () => {
    const s = changeSchedule(
      rent,
      { rhythm: monthly(25) },
      day('2026-01-10'),
      [],
    );
    expect(dates(s)).toEqual(['2026-01-05', '2026-02-25', '2026-03-25']);
  });

  it('moves a due date still to come within its month', () => {
    const s = changeSchedule(
      rent,
      { rhythm: monthly(25) },
      day('2026-01-03'),
      [],
    );
    expect(dates(s)).toEqual(['2026-01-25', '2026-02-25', '2026-03-25']);
  });

  it('keeps a due date paid early and gives its month no second one', () => {
    const s = changeSchedule(rent, { rhythm: monthly(25) }, day('2026-01-03'), [
      day('2026-01-05'),
    ]);
    expect(dates(s)).toEqual(['2026-01-05', '2026-02-25', '2026-03-25']);
  });

  it('can be changed back', () => {
    const today = day('2026-01-10');
    const moved = changeSchedule(rent, { rhythm: monthly(25) }, today, []);
    const back = changeSchedule(moved, { rhythm: monthly(5) }, today, []);
    expect(back).toEqual(rent);
  });

  it('changes twice on one day', () => {
    const today = day('2026-01-10');
    const once = changeSchedule(rent, { rhythm: monthly(25) }, today, []);
    const twice = changeSchedule(once, { rhythm: monthly(1) }, today, []);
    expect(dates(twice)).toEqual(['2026-01-05', '2026-02-01', '2026-03-01']);
  });

  it('turns a monthly bill into a weekly one from the chosen day', () => {
    const s = changeSchedule(
      rent,
      { rhythm: weekly('2026-01-16'), first: day('2026-01-16') },
      day('2026-01-10'),
      [],
    );
    expect(scheduleDates(s, window('2026-01-01', '2026-02-01'))).toEqual([
      '2026-01-05',
      '2026-01-16',
      '2026-01-23',
      '2026-01-30',
    ]);
  });

  it('is the same schedule when nothing changes', () => {
    const today = day('2026-01-10');
    expect(
      changeSchedule(
        rent,
        { rhythm: monthly(5), first: day('2026-02-05') },
        today,
        [],
      ),
    ).toBe(rent);
    expect(changeSchedule(rent, { rhythm: monthly(5) }, today, [])).toBe(rent);
  });

  it('postpones when the next date is moved on', () => {
    const s = changeSchedule(
      rent,
      { rhythm: monthly(5), first: day('2026-03-05') },
      day('2026-01-10'),
      [],
    );
    expect(dates(s)).toEqual(['2026-01-05', '2026-03-05']);
  });
});

describe('nextOpenDue and plainMonthlyDay', () => {
  it('skips what is settled', () => {
    expect(
      nextOpenDue(
        monthlyOn(5),
        day('2026-01-01'),
        new Set([day('2026-01-05')]),
      ),
    ).toBe('2026-02-05');
  });

  it('reads a start that excludes nothing as plain', () => {
    const s = startSchedule(monthly(5), day('2026-02-05'));
    expect(plainMonthlyDay(s, day('2026-01-10'), [])).toBe(5);
    expect(plainMonthlyDay(s, day('2026-01-01'), [])).toBeNull();
  });
});
