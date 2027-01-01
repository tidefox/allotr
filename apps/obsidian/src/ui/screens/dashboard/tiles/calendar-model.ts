import {
  addDays,
  money,
  type BillView,
  type CalendarDayView,
  type CalendarView,
  type LocalDate,
  type Money,
} from '@allotr/shared';
import { monthRange, type MonthRange } from '@/features/calendar/model';

export type UpcomingKind = 'bill' | 'iou' | 'payday';

export type UpcomingItem = Readonly<{
  key: string;
  date: LocalDate;
  kind: UpcomingKind;
  label: string;
  /** Signed like an entry: money going out is negative; null for a payday. */
  amount: Money | null;
}>;

function negate(amount: Money): Money {
  return money(-amount.amountMinor, amount.currency);
}

/** How many days ahead the list looks, past the end of the month too. */
const AHEAD = 30;

/** The month of `today`, and the last day to ask the server for. */
export function calendarSpan(
  today: LocalDate,
): Readonly<{ month: MonthRange; to: LocalDate }> {
  const month = monthRange(today.slice(0, 7));
  const ahead = addDays(today, AHEAD);
  return { month, to: ahead > month.to ? ahead : month.to };
}

/** What a day's cell marks with a cube each, in the order they stand. */
export type DayMark = 'payday' | 'late' | 'bill' | 'paid' | 'iou';

/** The marks of a day; a bill that was not paid in time is `late`. */
export function marksOf(
  day: Pick<CalendarDayView, 'date' | 'payday' | 'bills' | 'ious'>,
  today: LocalDate,
): readonly DayMark[] {
  return [
    ...(day.payday ? ['payday' as const] : []),
    ...day.bills.map(({ paid }) =>
      paid
        ? ('paid' as const)
        : day.date < today
          ? ('late' as const)
          : ('bill' as const),
    ),
    ...day.ious.map(() => 'iou' as const),
  ];
}

/**
 * How many due items stand under a month of `weeks` rows, so that the tile is
 * about as tall for a month of four weeks as for one of six.
 */
export function listRoom(weeks: number): number {
  return Math.max(3, 9 - weeks);
}

/**
 * What falls due from `today` on, earliest first: unpaid
 * bills, IOUs and the expected paycheck. Names come from the bill list; the
 * amounts are the server's, with only the sign set for the direction.
 */
export function upcomingItems(
  calendar: CalendarView,
  bills: readonly BillView[],
  today: LocalDate,
  labels: Readonly<{ payday: string; bill: string }>,
): readonly UpcomingItem[] {
  const names = new Map(bills.map((b) => [b.id, b.name]));
  const items: UpcomingItem[] = [];
  for (const day of calendar.days) {
    if (day.date < today) continue;
    if (day.payday) {
      items.push({
        key: `${day.date}:payday`,
        date: day.date,
        kind: 'payday',
        label: labels.payday,
        amount: null,
      });
    }
    for (const bill of day.bills) {
      if (bill.paid) continue;
      items.push({
        key: `${day.date}:bill:${bill.billId}`,
        date: day.date,
        kind: 'bill',
        label: names.get(bill.billId) ?? labels.bill,
        amount: negate(bill.amount),
      });
    }
    for (const iou of day.ious) {
      items.push({
        key: `${day.date}:iou:${iou.iouId}`,
        date: day.date,
        kind: 'iou',
        label: iou.person,
        amount:
          iou.direction === 'owed-to-me'
            ? iou.outstanding
            : negate(iou.outstanding),
      });
    }
  }
  return items;
}
