import type {
  AccountView,
  CategoryView,
  LocalDate,
  TransactionView,
} from '@allotr/shared';
import { entryRows, type EntryRow } from '@/features/today/entries';
import { rowTexts } from '@/features/ledger/format';
import { t } from '@/messages/t';
import type { AmountKind } from '@/components/amount';

// Today's entries for the dashboard tile, in the order the server sent
// them, each with the time of day it was given.

export interface DashboardEntry extends EntryRow {
  /** The day it is dated. */
  day: LocalDate;
  /** `HH:MM`, or null when the entry has no time of day. */
  time: string | null;
  /** The payee, else the note, else the category or kind. */
  main: string;
  /** The note, when `main` is the payee. */
  detail: string | null;
  /** The category, only when `main` is not already showing it. */
  category: string | null;
}

export function dashboardEntries(
  transactions: readonly TransactionView[],
  accounts: readonly AccountView[],
  categories: readonly CategoryView[],
): DashboardEntry[] {
  const sent = new Map(transactions.map((e) => [e.id, e]));
  return entryRows(transactions, accounts, categories).flatMap((row) => {
    const entry = sent.get(row.id);
    if (entry === undefined) return [];
    const { title, detail } = rowTexts(
      row,
      row.title ?? t(`ledger.kinds.${row.kind}`),
    );
    return {
      ...row,
      day: entry.occurredOn,
      time: entry.occurredTime?.slice(0, 5) ?? null,
      main: title,
      detail,
      category: row.title === title ? null : row.title,
    };
  });
}

/** Entries under the day they are dated, in the order they came. */
export function byDay(
  entries: readonly DashboardEntry[],
): Readonly<{ day: LocalDate; entries: readonly DashboardEntry[] }>[] {
  const days = new Map<LocalDate, DashboardEntry[]>();
  for (const entry of entries) {
    const same = days.get(entry.day);
    if (same === undefined) days.set(entry.day, [entry]);
    else same.push(entry);
  }
  return [...days].map(([day, list]) => ({ day, entries: list }));
}

/**
 * How an entry's amount is drawn: a move between the user's own accounts
 * has no direction, anything else is out or in. This is the ledger's rule
 * too, so an entry reads the same on the dashboard and in the list.
 */
export function entryAmountKind(
  row: Pick<EntryRow, 'moves' | 'amount'>,
): AmountKind {
  if (row.moves) return 'transfer';
  return (row.amount?.amountMinor ?? 0) < 0 ? 'expense' : 'income';
}
