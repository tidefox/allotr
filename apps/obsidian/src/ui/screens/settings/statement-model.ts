import {
  statementLimits,
  type CsvAmount,
  type CsvMapping,
  type LocalDate,
  type StatementDecision,
  type StatementPreviewRow,
} from '@allotr/shared';

/** The file's bytes as base64, in pieces so a large one fits the stack. */
export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(binary);
}

export const tooLarge = (bytes: number) => bytes > statementLimits.bytes;

export type Decisions = Readonly<Record<number, StatementDecision>>;

export type Choice =
  | Readonly<{ kind: 'category'; categoryId: string }>
  | Readonly<{ kind: 'transfer'; accountId: string; entryId?: string }>
  | Readonly<{ kind: 'action'; action: 'add' | 'skip' | 'same' }>;

/** The decisions with one choice made for each of `rows`. */
export function choose(
  decisions: Decisions,
  rows: readonly number[],
  choice: Choice,
): Decisions {
  const next: Record<number, StatementDecision> = { ...decisions };
  for (const row of rows) {
    const before = next[row] ?? { row };
    if (choice.kind === 'action') {
      next[row] = { ...before, action: choice.action };
    } else if (choice.kind === 'category') {
      next[row] = { row, action: 'add', categoryId: choice.categoryId };
    } else {
      next[row] = {
        row,
        action: 'add',
        transferAccountId: choice.accountId,
        ...(choice.entryId === undefined
          ? {}
          : { transferEntryId: choice.entryId }),
      };
    }
  }
  return next;
}

export const needsCategory = (row: StatementPreviewRow): boolean =>
  row.action === 'add' &&
  row.categoryId === null &&
  row.transferAccountId === null;

export type Group = Readonly<{
  key: string;
  description: string;
  kind: 'expense' | 'income';
  rows: number[];
}>;

/** Rows that still need a category, together when they read the same. */
export function uncategorisedGroups(
  rows: readonly StatementPreviewRow[],
): Group[] {
  const groups = new Map<string, Group>();
  for (const row of rows) {
    if (!needsCategory(row)) continue;
    const kind = row.amount.amountMinor < 0 ? 'expense' : 'income';
    const key = `${kind}|${row.description.toLowerCase()}`;
    const group = groups.get(key);
    if (group === undefined) {
      groups.set(key, {
        key,
        description: row.description,
        kind,
        rows: [row.row],
      });
    } else {
      group.rows.push(row.row);
    }
  }
  return [...groups.values()].sort((a, b) => b.rows.length - a.rows.length);
}

const columnsOf = (amount: CsvAmount): number[] =>
  amount.kind === 'inOut'
    ? [amount.in, amount.out]
    : amount.kind === 'marker'
      ? [amount.column, amount.marker]
      : [amount.column];

/** The mapping with another way of writing amounts, keeping what it can. */
export function withAmountKind(
  mapping: CsvMapping,
  kind: CsvAmount['kind'],
  columns: number,
): CsvMapping {
  const used = columnsOf(mapping.amount);
  const free = Array.from({ length: columns }, (_, i) => i).filter(
    (i) => i !== mapping.date && i !== mapping.description && !used.includes(i),
  );
  const first = used[0] ?? 0;
  const second = used[1] ?? free[0] ?? first;
  const amount: CsvAmount =
    kind === 'signed'
      ? { kind, column: first }
      : kind === 'inOut'
        ? { kind, in: second, out: first }
        : { kind, column: first, marker: second };
  return { ...mapping, amount, flip: false };
}

const days = new Map<string, Intl.DateTimeFormat>();

/** A short calendar day, such as "5 Mar 2026"; never zone-shifted. */
export function formatDay(date: LocalDate, locale: string): string {
  let format = days.get(locale);
  if (format === undefined) {
    format = new Intl.DateTimeFormat(locale, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    });
    days.set(locale, format);
  }
  return format.format(new Date(`${date}T00:00:00Z`));
}
