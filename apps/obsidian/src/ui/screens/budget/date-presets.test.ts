import { localDate } from '@allotr/shared';
import { describe, expect, it } from 'vitest';
import {
  dueDates,
  entryDates,
  goalDates,
  monthsLater,
  ON_A_DATE,
  presetOf,
} from './date-presets.ts';

const day = localDate('2026-08-31');

describe('monthsLater', () => {
  it('keeps the day of the month', () => {
    expect(monthsLater(localDate('2026-10-15'), 3)).toBe('2027-01-15');
  });
  it('uses the last day of a shorter month and finds the day again', () => {
    expect(monthsLater(day, 1)).toBe('2026-09-30');
    expect(monthsLater(day, 6)).toBe('2027-02-28');
    expect(monthsLater(day, 7)).toBe('2027-03-31');
  });
});

describe('the presets', () => {
  it('say the day each one means', () => {
    expect(entryDates(day).map((p) => p.date)).toEqual([
      '2026-08-31',
      '2026-08-30',
    ]);
    expect(dueDates(day).map((p) => p.date)).toEqual([
      null,
      '2026-09-07',
      '2026-09-14',
      '2026-09-30',
    ]);
    expect(goalDates(day).map((p) => p.date)).toEqual([
      null,
      '2026-11-30',
      '2027-02-28',
      '2027-08-31',
    ]);
  });
  it('are found again from the value of a field', () => {
    const presets = dueDates(day);
    expect(presetOf(presets, '')).toBe('none');
    expect(presetOf(presets, '2026-09-07')).toBe('week');
    expect(presetOf(presets, '2026-12-24')).toBe(ON_A_DATE);
    expect(presetOf(presets, 'soon')).toBe(ON_A_DATE);
  });
});
