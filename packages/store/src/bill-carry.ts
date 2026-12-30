import { billSchedule, scheduleDates } from '@allotr/core';
import { localDate, type Bundle, type LocalDate } from '@allotr/shared';

// How a bundle carries a bill's `carryFrom` (docs/domain.md "Daily usable").
// Export leaves it out when `latestDay` would say the same, so an earlier
// build still reads a ledger with no carry-over to keep, and import fills it
// in from the same day.

/** The latest day something in a bundle's entries and bills happened. */
export function latestDay(
  bundle: Pick<Bundle, 'transactions' | 'bills'>,
): LocalDate | undefined {
  const days = [
    ...bundle.transactions.map((t) => t.occurredOn),
    ...bundle.bills.flatMap((bill) => [
      ...bill.payments.map((p) => p.paidOn),
      ...(bill.skips ?? []).map((s) => s.skippedOn),
    ]),
  ];
  return days.reduce<LocalDate | undefined>(
    (latest, day) => (latest === undefined || day > latest ? day : latest),
    undefined,
  );
}

/**
 * Whether reading `carryFrom` as `fallback` would change what a bill carries
 * over: an open due date lies between the two.
 */
export function carryFromMatters(
  bill: Pick<
    Bundle['bills'][number],
    'dueDay' | 'schedule' | 'payments' | 'skips'
  >,
  carryFrom: string,
  fallback: LocalDate | undefined,
): boolean {
  if (fallback === undefined) return true;
  const from = localDate(carryFrom);
  const [first, end] = from < fallback ? [from, fallback] : [fallback, from];
  // A part may leave its due date open, so it does not count as settled.
  const settled = new Set(
    [
      ...bill.payments.filter((p) => p.amount === undefined),
      ...(bill.skips ?? []),
    ].map((s) => s.dueOn),
  );
  return scheduleDates(billSchedule(bill), { from: first, to: end }).some(
    (due) => !settled.has(due),
  );
}
