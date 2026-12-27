import {
  addDays,
  daysBetween,
  isoWeekday,
  localDate,
  money,
  type LocalDate,
  type Money,
} from '@allotr/shared';

/**
 * How much of `whole` is `part`, for drawing a bar's width only. Both come
 * from the server; the result is never shown as money. Zero or negative
 * `whole` draws an empty bar, and the fraction stays within 0–1.
 */
export function barFraction(part: number, whole: number): number {
  if (!(whole > 0) || !(part > 0)) return 0;
  // Two infinite figures have no ratio; draw them as a full bar.
  if (!Number.isFinite(whole)) return Number.isFinite(part) ? 0 : 1;
  return Math.min(1, part / whole);
}

/** The ISO 8601 week number of a calendar day (weeks start on Monday). */
export function isoWeek(date: LocalDate): number {
  // The week belongs to the year its Thursday falls in.
  const thursday = addDays(date, 4 - isoWeekday(date));
  const january1 = localDate(`${thursday.slice(0, 4)}-01-01`);
  return Math.floor(daysBetween(january1, thursday) / 7) + 1;
}

/**
 * Where today sits in the cycle, counted from dates (not money): the day
 * number from 1 and the cycle's length in days, from the day it opened to
 * the day before payday.
 */
export function cycleDays(
  openedOn: LocalDate,
  today: LocalDate,
  payday: LocalDate,
): { day: number; length: number } {
  const length = Math.max(1, daysBetween(openedOn, payday));
  const day = Math.min(length, Math.max(1, daysBetween(openedOn, today) + 1));
  return { day, length };
}

/**
 * Today's allowance against yesterday's, from the server's `allowanceChange`
 * with its sign dropped, so the arrow carries the direction. Null when there
 * is nothing to compare or nothing changed.
 */
export function yesterdayChange(
  change: Money | null,
): Readonly<{ up: boolean; amount: Money }> | null {
  if (change === null || change.amountMinor === 0) return null;
  return {
    up: change.amountMinor > 0,
    amount: money(Math.abs(change.amountMinor), change.currency),
  };
}

/** Half a cube between cells, and the padding at both sides of a cell. */
const PHONE_GAP = 0.5;
const PHONE_CELL_PAD = 1.5;

/**
 * Whether a phone `width` cubes wide shows its pools as three or four cells
 * in one row, name over amount. A character is a cube wide, so every amount
 * fits or none of them stack. One or two pools need no second line, and more
 * than four wrap (`phonePoolRows`).
 */
export function phonePoolsStack(
  amounts: readonly string[],
  width: number,
): boolean {
  const count = amounts.length;
  if (count < 3 || count > 4) return false;
  const cell = (width - PHONE_GAP * (count - 1)) / count - PHONE_CELL_PAD;
  return amounts.every((amount) => amount.length <= cell);
}

/** The longest amount that leaves a name room in half a phone's width. */
const HALF_ROW_AMOUNT = 10;

/**
 * Which pools take a whole row of a phone, from the lengths of their amounts:
 * a long one does, and so does one left without a neighbour. The rest share a
 * row in twos, in the order they came.
 */
export function phonePoolRows(amounts: readonly string[]): boolean[] {
  const half = amounts.map((amount) => amount.length <= HALF_ROW_AMOUNT);
  const whole: boolean[] = [];
  for (let i = 0; i < half.length;) {
    const pair = half[i] === true && half[i + 1] === true;
    whole.push(...(pair ? [false, false] : [true]));
    i += pair ? 2 : 1;
  }
  return whole;
}

/** The narrowest pool cell that still shows a name beside an amount, in cubes. */
const POOL_CELL = 22;
const POOL_ROWS = 3;

/**
 * The summary bar's pool grid from 600 px, in a pane `width` cubes wide: up
 * to three rows, filled down each column, and as many columns as fit. When
 * not every pool fits, `shown` leaves the last cell for a "+2 more" link.
 */
export function poolGrid(
  count: number,
  width: number,
): { rows: number; columns: number; shown: number } {
  const room = Math.max(1, Math.floor(width / POOL_CELL));
  const columns = Math.max(1, Math.min(room, Math.ceil(count / POOL_ROWS)));
  const cells = columns * POOL_ROWS;
  return {
    rows: Math.max(1, Math.min(POOL_ROWS, Math.ceil(count / columns))),
    columns,
    shown: count > cells ? cells - 1 : count,
  };
}
