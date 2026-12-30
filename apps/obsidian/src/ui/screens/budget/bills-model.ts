import {
  addDays,
  daysBetween,
  type BillView,
  type LocalDate,
  type Money,
  type TodayView,
} from '@allotr/shared';
import type { TimelineEvent } from '@/charts/timeline';

// View model for the Budget · bills sub-tab. Amounts are the server's; this
// joins the cycle's due dates to their bills and counts days.

export type DueItem = Readonly<{
  id: string;
  billId: string;
  /** Empty when the bill no longer exists. */
  name: string;
  /** The account it is paid from; null when the bill no longer exists. */
  accountId: string | null;
  /** The entry that paid this due date, when one is linked. */
  paymentEntryId: string | null;
  dueOn: LocalDate;
  paidOn: LocalDate | null;
  skippedOn: LocalDate | null;
  /** What it took once paid; what is left while it is open. */
  amount: Money;
  /** What parts have paid toward an open one; null when nothing has. */
  partPaid: Money | null;
}>;

export type BillsView = Readonly<{
  /** Open due dates, late ones of earlier cycles first. */
  upcoming: readonly DueItem[];
  /** Due dates marked paid this cycle, latest first. */
  paid: readonly DueItem[];
  /** Due dates skipped this cycle, earliest first. */
  skipped: readonly DueItem[];
  /** Active bills with no due date this cycle. */
  later: readonly BillView[];
  paused: readonly BillView[];
  timeline: Readonly<{
    /** Cycle days plus payday, which closes the axis. */
    days: number;
    today: number;
    events: readonly TimelineEvent[];
  }>;
}>;

export function billsView(
  today: TodayView,
  bills: readonly BillView[],
  labels: Readonly<{ payday: string; unknown: string }>,
  /** A short amount for the timeline's labels, such as "$950". */
  short?: (amount: Money) => string,
): BillsView {
  const byId = new Map(bills.map((bill) => [bill.id, bill]));
  const items: DueItem[] = today.cycleBills.map((due) => {
    const bill = byId.get(due.billId);
    return {
      id: `${due.billId}:${due.dueOn}`,
      billId: due.billId,
      name: bill?.name ?? '',
      accountId: bill?.accountId ?? null,
      paymentEntryId:
        bill?.payments.find((p) => p.dueOn === due.dueOn)?.transactionId ??
        null,
      dueOn: due.dueOn,
      paidOn: due.paidOn,
      skippedOn: due.skippedOn,
      amount: due.amount,
      partPaid: due.partPaid ?? null,
    };
  });
  const upcoming = items.filter(
    (item) => item.paidOn === null && item.skippedOn === null,
  );
  const skipped = items.filter((item) => item.skippedOn !== null);
  const paid = items
    .filter((item) => item.paidOn !== null)
    .sort((a, b) => (b.paidOn ?? '').localeCompare(a.paidOn ?? ''));
  const inCycle = new Set(items.map((item) => item.billId));

  const opened = today.cycle.openedOn;
  const days = Math.max(1, daysBetween(opened, today.cycleEnd) + 1);
  const events: TimelineEvent[] = [
    // The axis is this cycle: late due dates of earlier ones are not on it.
    ...items
      .filter((item) => item.dueOn >= opened && item.skippedOn === null)
      .map((item) => ({
        id: item.id,
        day: Math.min(days - 1, Math.max(0, daysBetween(opened, item.dueOn))),
        kind: 'bill' as const,
        label: item.name === '' ? labels.unknown : item.name,
        ...(short === undefined ? {} : { detail: short(item.amount) }),
        paid: item.paidOn !== null,
      })),
    {
      id: 'payday',
      day: days - 1,
      kind: 'payday' as const,
      label: labels.payday,
    },
  ];
  return {
    upcoming,
    paid,
    skipped,
    later: bills.filter((bill) => bill.active && !inCycle.has(bill.id)),
    paused: bills.filter((bill) => !bill.active),
    timeline: {
      days,
      today: Math.min(days - 1, Math.max(0, daysBetween(opened, today.today))),
      events,
    },
  };
}

/** The date a cycle day falls on, for the timeline's labels. */
export function cycleDayDate(opened: LocalDate, day: number): LocalDate {
  return addDays(opened, day);
}

/**
 * Where a due date stands against today: `late` by a number of days, due
 * `today`, or still `in` a number of days. Day counting only. A bill that is
 * late is named late wherever it appears, not "today".
 */
export function dueStatus(
  dueOn: LocalDate,
  today: LocalDate,
): Readonly<{ state: 'late' | 'today' | 'in'; days: number }> {
  const days = daysBetween(today, dueOn);
  if (days < 0) return { state: 'late', days: -days };
  return days === 0 ? { state: 'today', days: 0 } : { state: 'in', days };
}
