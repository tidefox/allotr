import {
  addDays,
  daysBetween,
  money,
  spellingKey,
  type BillSchedule,
  type LocalDate,
  type Money,
} from '@allotr/shared';
import type {
  AccountId,
  CategoryId,
  PayeeId,
  TransactionId,
} from '../ledger/types.ts';
import { adjustmentEntries } from './adjustments.ts';
import {
  MATCH_CLOSE_PERCENT,
  MATCH_DAYS_EARLY,
  MATCH_DAYS_LATE,
} from './bill-matching.ts';
import { scheduleDates } from './schedule.ts';
import type { LedgerView } from './types.ts';

// Repeating income and transfers (docs/domain.md "Recurring entries", ADR
// 0048): which due dates are open, which may be posted by itself, and which
// entry logged by hand already covers one. Nothing here is money: no figure
// reads a recurring entry.

/** Auto-posting catches up at most this many of the latest due dates. */
export const AUTO_CATCH_UP_DATES = 3;

export type RecurringKind = 'income' | 'transfer';

/**
 * The open due dates from `since` through `through`: scheduled and not in
 * `handled` (logged or skipped).
 */
export function openRecurringDates(
  rule: Readonly<{ schedule: BillSchedule; since: LocalDate }>,
  handled: ReadonlySet<LocalDate>,
  through: LocalDate,
): LocalDate[] {
  return scheduleDates(rule.schedule, {
    from: rule.since,
    to: addDays(through, 1),
  }).filter((date) => !handled.has(date));
}

/**
 * The due dates to post on `today`: among the latest `AUTO_CATCH_UP_DATES`
 * due since auto-posting was on, those never handled. `touched` holds every
 * date something ever happened to, so an undone or skipped one is never
 * posted again. The window is taken before leaving those out, so handling a
 * date never brings an older one into it.
 */
export function autoPostDates(
  rule: Readonly<{
    schedule: BillSchedule;
    since: LocalDate;
    autoFrom: LocalDate;
  }>,
  touched: ReadonlySet<LocalDate>,
  today: LocalDate,
): LocalDate[] {
  return scheduleDates(rule.schedule, {
    from: rule.autoFrom > rule.since ? rule.autoFrom : rule.since,
    to: addDays(today, 1),
  })
    .slice(-AUTO_CATCH_UP_DATES)
    .filter((date) => !touched.has(date));
}

/**
 * How many days before and after `dueOn` an entry can be dated and still be
 * that date's: the bill-matching window, kept inside half the time to the
 * next date before it and short of the whole time after it.
 */
export function matchWindow(
  schedule: BillSchedule,
  dueOn: LocalDate,
): Readonly<{ early: number; late: number }> {
  // The longest a schedule's step can be is ten years.
  const next = scheduleDates(schedule, {
    from: addDays(dueOn, 1),
    to: addDays(dueOn, 3700),
  })[0];
  const gap = next === undefined ? 366 : daysBetween(dueOn, next);
  return {
    early: Math.min(MATCH_DAYS_EARLY, Math.floor(gap / 2)),
    late: Math.min(MATCH_DAYS_LATE, gap - 1),
  };
}

/** A due date that an entry logged by hand could cover. */
export type ExpectedDate = Readonly<{
  recurringId: string;
  dueOn: LocalDate;
  schedule: BillSchedule;
  kind: RecurringKind;
  /** Where income arrives; where a transfer leaves. */
  accountId: AccountId;
  /** A transfer's destination. */
  toAccountId: AccountId | null;
  amount: Money;
  /** Income's category, as it counts now. */
  categoryId: CategoryId | null;
  /** The note and payee of the template. */
  names: readonly string[];
}>;

/** An income or transfer in the ledger. */
export type RecordedEntry = Readonly<{
  id: TransactionId;
  on: LocalDate;
  createdAt: string;
  kind: RecurringKind;
  accountId: AccountId;
  toAccountId: AccountId | null;
  amount: Money;
  categoryId: CategoryId | null;
  names: readonly string[];
}>;

export type RecurringMatch = Readonly<{
  recurringId: string;
  dueOn: LocalDate;
  entryId: TransactionId;
}>;

const keys = (names: readonly string[]) =>
  names.flatMap((name) => spellingKey(name) ?? []);

/**
 * How many days apart `entry` and `due` are when the entry looks like that
 * date's; null when it does not. Same kind, accounts and currency, an amount
 * equal or close, a date inside the window, and for income also the same
 * category or name.
 */
export function recordedDistance(
  entry: RecordedEntry,
  due: ExpectedDate,
): number | null {
  if (
    entry.kind !== due.kind ||
    entry.accountId !== due.accountId ||
    entry.toAccountId !== due.toAccountId ||
    entry.amount.currency !== due.amount.currency ||
    Math.abs(entry.amount.amountMinor - due.amount.amountMinor) * 100 >
      due.amount.amountMinor * MATCH_CLOSE_PERCENT
  ) {
    return null;
  }
  const late = daysBetween(due.dueOn, entry.on);
  const window = matchWindow(due.schedule, due.dueOn);
  if (late < -window.early || late > window.late) return null;
  if (due.kind === 'income') {
    const theirs = new Set(keys(entry.names));
    const sameName = keys(due.names).some((name) => theirs.has(name));
    const sameCategory =
      due.categoryId !== null && entry.categoryId === due.categoryId;
    if (!sameName && !sameCategory) return null;
  }
  return Math.abs(late);
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * At most one entry for each due date and one date for each entry: the
 * nearest first, then the oldest date; the entry's date, time of recording
 * and IDs settle the rest, so the order of the input never does.
 */
export function matchRecurring(
  entries: readonly RecordedEntry[],
  dates: readonly ExpectedDate[],
): RecurringMatch[] {
  const pairs = entries.flatMap((entry) =>
    dates.flatMap((due) => {
      const distance = recordedDistance(entry, due);
      return distance === null ? [] : [{ entry, due, distance }];
    }),
  );
  pairs.sort(
    (a, b) =>
      a.distance - b.distance ||
      compare(a.due.dueOn, b.due.dueOn) ||
      compare(a.entry.on, b.entry.on) ||
      compare(a.entry.createdAt, b.entry.createdAt) ||
      compare(a.entry.id, b.entry.id) ||
      compare(a.due.recurringId, b.due.recurringId),
  );
  const usedEntries = new Set<string>();
  const usedDates = new Set<string>();
  const found: RecurringMatch[] = [];
  for (const { entry, due } of pairs) {
    const date = `${due.recurringId}|${due.dueOn}`;
    if (usedEntries.has(entry.id) || usedDates.has(date)) continue;
    usedEntries.add(entry.id);
    usedDates.add(date);
    found.push({
      recurringId: due.recurringId,
      dueOn: due.dueOn,
      entryId: entry.id,
    });
  }
  return found;
}

/**
 * The income and transfers that can cover a due date: live, between the
 * user's own accounts or into one, not a balance adjustment, and not in
 * `taken`. `canonical` follows category merges.
 */
export function recordedEntries(
  view: LedgerView,
  taken: ReadonlySet<string>,
  canonical: (id: CategoryId) => CategoryId,
  payeeNames: ReadonlyMap<PayeeId, string> = new Map(),
): RecordedEntry[] {
  const reversed = new Set(view.ledger.map((t) => t.reversesId));
  const adjustments = adjustmentEntries(view);
  return view.ledger.flatMap((entry): RecordedEntry[] => {
    if (
      (entry.kind !== 'income' && entry.kind !== 'transfer') ||
      entry.reversesId !== null ||
      reversed.has(entry.id) ||
      taken.has(entry.id) ||
      adjustments.has(entry.id)
    ) {
      return [];
    }
    const own = entry.postings.filter(
      (p) => view.chart.get(p.accountId)?.systemRole == null,
    );
    const from = own.find((p) => p.amount.amountMinor < 0);
    const into = own.find((p) => p.amount.amountMinor > 0);
    if (into === undefined) return [];
    if (entry.kind === 'transfer' && from === undefined) return [];
    const side = entry.kind === 'transfer' && from !== undefined ? from : into;
    const names = [
      entry.note,
      entry.payeeId === null ? null : payeeNames.get(entry.payeeId),
    ].flatMap((name) => name ?? []);
    return [
      {
        id: entry.id,
        on: entry.occurredOn,
        createdAt: entry.createdAt,
        kind: entry.kind,
        accountId: side.accountId,
        toAccountId: entry.kind === 'transfer' ? into.accountId : null,
        amount: money(Math.abs(side.amount.amountMinor), side.amount.currency),
        categoryId:
          entry.categoryId === null ? null : canonical(entry.categoryId),
        names,
      },
    ];
  });
}
