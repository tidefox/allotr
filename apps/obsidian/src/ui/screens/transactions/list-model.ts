import {
  daysBetween,
  type AccountView,
  type CategoryView,
  type LocalDate,
  type Money,
  type TransactionListView,
  type TransactionView,
} from '@allotr/shared';
import { rowTexts, rowTitle } from '@/features/ledger/format';
import { formatTerminalDay } from '@/features/today/format';
import { ledgerRows, type LedgerKind } from '@/features/ledger/rows';
import { entryCategoryIds } from '@/lib/entry-categories';
import { type CategoryStyle } from '@/lib/category-style';
import { formatMoney, formatSigned } from '@/lib/format-money';
import { t } from '@/messages/t';
import { linkRoleOf } from './detail/withdrawal-link-model.ts';
import { isDateSort, type Group, type Sort } from './search-params.ts';
import { charsOf } from '@/lib/chars';

type EntryTotals = TransactionListView['totals'];
type ListEntry = TransactionListView['transactions'][number];

// The Transactions list as sections of rows. Every figure comes from the
// server (`totals`, `groups`, `dayTotals`); this file only orders, labels
// and formats them.

export interface TxRow {
  id: string;
  kind: LedgerKind;
  /** `HH:MM`, or null when the entry has no time of day. */
  time: string | null;
  /** The payee, else the note, else the category or kind. */
  title: string;
  /** The note, when the title is the payee. */
  detail: string | null;
  /** `Parent › Category`, "Split: …", or null. */
  category: string | null;
  /** The same in few characters for the list: `Cafés`, or `Cafés +2`. */
  categoryShort: string | null;
  /** One account, or `from → to` for a transfer. */
  account: string;
  /** Signed from the user's side; unsigned for a transfer. */
  amount: Money | null;
  /** The bill this payment settled, by name. */
  bill: string | null;
  /** Which end of a withdrawal link that counts this entry is (ADR 0038). */
  link: 'expense' | 'withdrawal' | null;
  moves: boolean;
  /** Deleted, and listed because the user asked for deleted entries. */
  deleted: boolean;
  /** The undo that deleted another entry. */
  undo: boolean;
  style: CategoryStyle | null;
}

export interface TxSection {
  key: string;
  /** Null for an ungrouped list: no header row. */
  title: string | null;
  /** The group's figure, formatted by the server's own numbers. */
  total: string | null;
  /** The sign of a day's net, which colours its figure; null for none. */
  totalTone: 'positive' | 'negative' | null;
  /** `today` or `yesterday`, which a day header says before its date. */
  relative?: 'today' | 'yesterday' | null;
  /** A day's date alone; `title` also says that it is today or yesterday. */
  heading?: string | null;
  rows: TxRow[];
}

/**
 * A row's category in a narrow column: its own name, without the parent the
 * detail shows, and for a split the first name and how many more there are.
 */
export function entryCategoryShort(
  entry: TransactionView,
  categories: readonly CategoryView[],
): string | null {
  if (entry.adjustment === true) return t('entries.adjustmentShort');
  const names = new Map(categories.map((c) => [c.id, c.name]));
  const [first, ...rest] = entryCategoryIds(entry).flatMap(
    (id) => names.get(id) ?? [],
  );
  if (first === undefined) return null;
  return rest.length === 0
    ? first
    : t('entries.splitShort', { name: first, count: rest.length });
}

/** `Parent › Category` for one category; a split lists its names. */
export function entryCategoryLabel(
  entry: TransactionView,
  categories: readonly CategoryView[],
): string | null {
  if (entry.adjustment === true) return t('entries.adjustment');
  const byId = new Map(categories.map((c) => [c.id, c]));
  const labels = entryCategoryIds(entry).flatMap((id) => {
    const category = byId.get(id);
    if (category === undefined) return [];
    const parent =
      category.parentId === null ? undefined : byId.get(category.parentId);
    return [
      parent === undefined
        ? category.name
        : `${parent.name} › ${category.name}`,
    ];
  });
  if (labels.length <= 1) return labels[0] ?? null;
  return t('entries.split', { names: labels.join(', ') });
}

export function txRows(
  transactions: readonly ListEntry[],
  accounts: readonly AccountView[],
  categories: readonly CategoryView[],
): TxRow[] {
  const byId = new Map(transactions.map((e) => [e.id, e]));
  const ledger = ledgerRows(transactions, accounts, categories);
  const rowById = new Map(ledger.map((row) => [row.id, row]));
  return ledger.map((row, index) => {
    const entry = transactions[index];
    const source =
      entry === undefined
        ? undefined
        : entry.reversesId === null
          ? entry
          : (byId.get(entry.reversesId) ?? entry);
    // An undo is named like the row it undoes, when that is loaded too.
    const undone =
      row.reversesId === null ? undefined : rowById.get(row.reversesId);
    return {
      id: row.id,
      kind: row.kind,
      time: entry?.occurredTime?.slice(0, 5) ?? null,
      ...(row.kind === 'reversal'
        ? {
            title:
              undone === undefined
                ? rowTitle(row)
                : t('ledger.undoOf', {
                    title: rowTexts(undone, rowTitle(undone)).title,
                  }),
            detail: null,
          }
        : rowTexts(row, rowTitle(row))),
      category:
        source === undefined ? null : entryCategoryLabel(source, categories),
      categoryShort:
        source === undefined ? null : entryCategoryShort(source, categories),
      account: row.accounts.join(' → '),
      amount: row.amount,
      bill: entry?.billId == null ? null : (entry.billName ?? null),
      link: entry === undefined ? null : linkRoleOf(entry, true),
      moves: row.moves,
      deleted: row.undone,
      undo: row.kind === 'reversal',
      style: row.style,
    };
  });
}

/**
 * One figure of the summary line: `14 entries`, `spent $12.00`. The value
 * is set in bold; the count comes before its word, money after.
 */
export interface SummaryPart {
  key: string;
  label: string;
  value: string;
  valueFirst?: boolean;
  /** The currency of a figure; figures of one currency read as one line. */
  currency?: string;
}

/** `34 entries`, `spent $12.00`. */
export function summaryText(part: SummaryPart): string {
  return part.valueFirst === true
    ? `${part.value} ${part.label}`
    : `${part.label} ${part.value}`;
}

/** The parts of each currency, one line each. */
export function summaryLines(
  parts: readonly SummaryPart[],
): (readonly SummaryPart[])[] {
  const lines = new Map<string, SummaryPart[]>();
  for (const part of parts) {
    const line = lines.get(part.currency ?? '');
    if (line === undefined) lines.set(part.currency ?? '', [part]);
    else line.push(part);
  }
  return [...lines.values()];
}

/** Spent, income and net, one block per currency, from the server. */
export function totalsParts(totals: EntryTotals): SummaryPart[] {
  return totals.byCurrency.flatMap((block) => {
    const currency = block.spent.currency;
    return [
      {
        key: `spent-${currency}`,
        currency,
        label: t('transactions.list.spent'),
        value: formatMoney(block.spent),
      },
      {
        key: `income-${currency}`,
        currency,
        label: t('transactions.list.income'),
        value: formatMoney(block.income),
      },
      {
        key: `net-${currency}`,
        currency,
        label: t('transactions.list.net'),
        value: formatSigned(block.net),
      },
      ...(block.adjustments === undefined
        ? []
        : [
            {
              key: `adjustments-${currency}`,
              currency,
              label: t('transactions.list.adjustments'),
              value: formatSigned(block.adjustments),
            },
          ]),
    ];
  });
}

export function summaryParts(totals: EntryTotals): SummaryPart[] {
  return [
    {
      key: 'count',
      label: t('transactions.list.countLabel', { count: totals.count }),
      value: String(totals.count),
      valueFirst: true,
    },
    ...totalsParts(totals),
  ];
}

/** `today` or `yesterday` by the user's own calendar, else null. */
export function relativeDay(
  day: LocalDate,
  today: LocalDate | undefined,
): 'today' | 'yesterday' | null {
  if (today === undefined) return null;
  const ago = daysBetween(day, today);
  return ago === 0 ? 'today' : ago === 1 ? 'yesterday' : null;
}

/** `fri oct 09`, with the year when it is not this one. */
export function entryDay(
  day: LocalDate,
  today: LocalDate | undefined,
  locale: string,
): string {
  const label = formatTerminalDay(day, locale);
  const year = day.slice(0, 4);
  return today === undefined || year === today.slice(0, 4)
    ? label
    : `${label} ${year}`;
}

const UNCATEGORISED = '__none__';

/** A day net's colour: the sign of a server figure, nothing is added. */
export function signTone(amountMinor: number): 'positive' | 'negative' | null {
  if (amountMinor > 0) return 'positive';
  return amountMinor < 0 ? 'negative' : null;
}

/** A category group's own figure: what was spent, else what came in. */
export function groupTotal(totals: EntryTotals): string | null {
  const spent = totals.byCurrency
    .filter((b) => b.spent.amountMinor !== 0)
    .map((b) => formatMoney(b.spent));
  if (spent.length > 0) return spent.join(' · ');
  const income = totals.byCurrency
    .filter((b) => b.income.amountMinor !== 0)
    .map((b) => formatMoney(b.income));
  if (income.length > 0) return income.join(' · ');
  const adjusted = totals.byCurrency.flatMap((b) =>
    b.adjustments === undefined ? [] : [formatSigned(b.adjustments)],
  );
  return adjusted.length > 0 ? adjusted.join(' · ') : null;
}

/** The characters of the widest amount, so amounts share one column. */
export function amountWidth(rows: readonly TxRow[]): number {
  return rows.reduce((widest, { amount, moves }) => {
    if (amount === null) return widest;
    const text = moves ? `↔ ${formatMoney(amount)}` : formatSigned(amount);
    return Math.max(widest, charsOf(text).length);
  }, 0);
}

/**
 * The cubes the longest of some names takes. Names are set in the text face,
 * whose letters are narrower than a cube; four fifths leaves room for wide
 * ones.
 */
export function namesWidth(names: readonly string[]): number {
  const longest = names.reduce(
    (n, name) => Math.max(n, charsOf(name).length),
    0,
  );
  return Math.ceil(longest * 0.8);
}

export function sections(input: {
  transactions: readonly ListEntry[];
  accounts: readonly AccountView[];
  categories: readonly CategoryView[];
  group: Group;
  sort: Sort;
  /** The first page's figures; they cover every matching entry. */
  groups: TransactionListView['groups'];
  /** Every loaded page's day nets. */
  dayTotals: TransactionListView['dayTotals'];
  /** The user's today, to mark its day header. */
  today?: LocalDate | undefined;
  locale: string;
}): TxSection[] {
  const { transactions, accounts, categories, group, sort, locale } = input;
  const rows = txRows(transactions, accounts, categories);
  // Days mean nothing when the list runs by amount: one flat list.
  if (group === 'none' || (group === 'day' && !isDateSort(sort))) {
    return [{ key: 'all', title: null, total: null, totalTone: null, rows }];
  }
  if (group === 'day') {
    const net = new Map(input.dayTotals.map((d) => [d.date as string, d.net]));
    const days: TxSection[] = [];
    rows.forEach((row, index) => {
      const day = transactions[index]?.occurredOn ?? '';
      const last = days.at(-1);
      if (last?.key === day) {
        last.rows.push(row);
        return;
      }
      const dayNet = net.get(day);
      const label = entryDay(day as LocalDate, input.today, locale);
      const relative = relativeDay(day as LocalDate, input.today);
      days.push({
        key: day,
        title:
          relative === null
            ? label
            : t(`transactions.list.${relative}`, { day: label }),
        total: dayNet === undefined ? null : formatSigned(dayNet),
        totalTone: dayNet === undefined ? null : signTone(dayNet.amountMinor),
        relative,
        heading: label,
        rows: [row],
      });
    });
    return days;
  }
  const byId = new Map(categories.map((c) => [c.id, c]));
  const totals = new Map(input.groups.map((g) => [g.key ?? UNCATEGORISED, g]));
  const found = new Map<string, TxSection>();
  rows.forEach((row, index) => {
    // The server says which groups an entry is counted in: a split is in
    // each of its categories, like the group totals.
    const keys = transactions[index]?.groupKeys ?? [];
    for (const groupKey of keys.length === 0 ? [null] : keys) {
      const key = groupKey ?? UNCATEGORISED;
      let section = found.get(key);
      if (section === undefined) {
        const category = byId.get(key);
        const parent =
          category?.parentId == null ? undefined : byId.get(category.parentId);
        const server = totals.get(key);
        section = {
          key,
          title:
            category === undefined
              ? t('transactions.list.uncategorised')
              : parent === undefined
                ? category.name
                : `${parent.name} › ${category.name}`,
          total: server === undefined ? null : groupTotal(server),
          totalTone: null,
          rows: [],
        };
        found.set(key, section);
      }
      section.rows.push(row);
    }
  });
  return [...found.values()].sort((a, b) => {
    if (a.key === UNCATEGORISED) return 1;
    if (b.key === UNCATEGORISED) return -1;
    return (a.title ?? '').localeCompare(b.title ?? '');
  });
}
