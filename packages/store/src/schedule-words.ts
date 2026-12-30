import type { Rhythm } from '@allotr/core';
import { isoWeekday } from '@allotr/shared';

// A schedule in words, for messages that refuse a request
// (docs/domain.md "Bill schedules").

const WEEKDAYS = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** Such as `every 2 weeks on Friday` or `every year on 12 March`. */
export function scheduleWords({ unit, every, day, anchor }: Rhythm): string {
  const often =
    every === 1 ? `every ${unit}` : `every ${String(every)} ${unit}s`;
  if (unit === 'week') {
    const weekday =
      anchor === undefined ? '' : (WEEKDAYS[isoWeekday(anchor) - 1] ?? '');
    return `${often} on ${weekday}`;
  }
  if (unit === 'month') return `${often} on day ${String(day)}`;
  const month = MONTHS[Number(anchor?.slice(5, 7)) - 1] ?? '';
  return `${often} on ${String(day)} ${month}`;
}
