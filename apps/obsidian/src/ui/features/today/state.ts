import type { CycleDayView } from '@allotr/shared';

/** Today's row of the cycle series: the last day with figures. */
export function todayRow(
  days: readonly CycleDayView[],
): CycleDayView | undefined {
  return days.filter((day) => day.cumulativeSpent !== null).at(-1);
}
