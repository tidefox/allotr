import { localDate, money, type CycleDayView } from '@allotr/shared';
import { describe, expect, it } from 'vitest';
import { todayRow } from './state.ts';

const usd = (amountMinor: number) => money(amountMinor, 'USD');
const day = (
  date: string,
  cumulative: number | null,
  pace: number,
): CycleDayView => ({
  date: localDate(date),
  spent: cumulative === null ? null : usd(0),
  cumulativeSpent: cumulative === null ? null : usd(cumulative),
  pace: usd(pace),
  dailyPace: usd(pace),
  availableEnd: cumulative === null ? null : usd(0),
  allowance: cumulative === null ? null : usd(0),
  forecast: null,
  forecastLow: null,
  forecastHigh: null,
});

describe('todayRow', () => {
  const days = [
    day('2026-04-01', 500, 1000),
    day('2026-04-02', 2500, 2000),
    day('2026-04-03', null, 3000),
  ];

  it("finds today's row: the last with figures", () => {
    expect(todayRow(days)?.date).toBe('2026-04-02');
  });
});
