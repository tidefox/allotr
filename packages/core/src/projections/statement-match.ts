import {
  daysBetween,
  spellingKey,
  STATEMENT_MATCH_DAYS,
  uuidv5,
  type LeftOutReason,
  type LocalDate,
  type StatementRow,
} from '@allotr/shared';

// Which rows of a statement the account has already (docs/domain.md
// "Statement import", ADR 0049). Entries are judged by what they did to the
// account, whatever their kind. Pure: today is an input.

/** How a row is known again: the bank's id, or a fingerprint of its text. */
export type KeyKind = 'bank' | 'print';

export type RowKey = Readonly<{ kind: KeyKind; key: string }>;

/** A key remembered for this account. `entryId` null: its entry is undone. */
export type KnownKey = RowKey & Readonly<{ entryId: string | null }>;

/** An entry in effect, by what it did to the account. */
export type AccountEntry = Readonly<{
  id: string;
  date: LocalDate;
  amountMinor: number;
  /** The kinds of key it already has for this account. */
  keys: ReadonlySet<KeyKind>;
}>;

export type RowMatch = Readonly<
  | { kind: 'new' }
  /** Imported before. */
  | { kind: 'imported'; entryId: string }
  /** An entry nobody imported looks to be this row. */
  | { kind: 'probable'; entryId: string }
  | { kind: 'left-out'; reason: LeftOutReason; includable: boolean }
>;

export type MatchedRow = Readonly<{ key: RowKey; match: RowMatch }>;

// Fixed for good: remembered fingerprints are compared with new ones.
const fingerprintSpace = '6b0c9d0a-2f57-4f43-9a0a-1f6a3f1c7e55';

/**
 * A fingerprint of a row without a bank id. `occurrence` counts the rows of
 * one file that look the same, from 1, so two equal payments on a day are
 * two entries, and reading the file again finds both.
 */
function fingerprint(row: StatementRow, occurrence: number): string {
  const text = `${row.date}|${String(row.amount.amountMinor)}|${spellingKey(row.description) ?? ''}`;
  return `${uuidv5(fingerprintSpace, text)}#${String(occurrence)}`;
}

/**
 * The key of each row, in file order. A bank id that the file used already
 * does not name a second row: that one is known by its fingerprint.
 */
export function rowKeys(
  rows: readonly StatementRow[],
): Readonly<{ key: RowKey; repeatedId: boolean }>[] {
  const ids = new Set<string>();
  const seen = new Map<string, number>();
  return rows.map((row) => {
    if (row.bankId !== undefined && !ids.has(row.bankId)) {
      ids.add(row.bankId);
      return { key: { kind: 'bank', key: row.bankId }, repeatedId: false };
    }
    const base = fingerprint(row, 0);
    const occurrence = (seen.get(base) ?? 0) + 1;
    seen.set(base, occurrence);
    return {
      key: { kind: 'print', key: fingerprint(row, occurrence) },
      repeatedId: row.bankId !== undefined,
    };
  });
}

/**
 * Pairs rows with entries of the same amount dated within the window, one to
 * one, the nearest dates first; row order and then entry order settle ties.
 */
export function pairByDate(
  rows: readonly Readonly<{
    index: number;
    date: LocalDate;
    amountMinor: number;
  }>[],
  entries: readonly Readonly<{
    id: string;
    date: LocalDate;
    amountMinor: number;
  }>[],
  fits: (row: number, entry: number) => boolean = () => true,
): Map<number, string> {
  const byAmount = new Map<number, number[]>();
  entries.forEach((entry, at) => {
    const list = byAmount.get(entry.amountMinor);
    if (list === undefined) byAmount.set(entry.amountMinor, [at]);
    else list.push(at);
  });
  const pairs: { distance: number; row: number; entry: number }[] = [];
  rows.forEach((row, r) => {
    for (const e of byAmount.get(row.amountMinor) ?? []) {
      const entry = entries[e];
      if (entry === undefined) continue;
      const distance = Math.abs(daysBetween(row.date, entry.date));
      if (distance <= STATEMENT_MATCH_DAYS && fits(r, e)) {
        pairs.push({ distance, row: r, entry: e });
      }
    }
  });
  pairs.sort(
    (a, b) => a.distance - b.distance || a.row - b.row || a.entry - b.entry,
  );
  const found = new Map<number, string>();
  const taken = new Set<number>();
  for (const { row, entry } of pairs) {
    const index = rows[row]?.index;
    const id = entries[entry]?.id;
    if (index === undefined || id === undefined) continue;
    if (found.has(index) || taken.has(entry)) continue;
    found.set(index, id);
    taken.add(entry);
  }
  return found;
}

export type MatchContext = Readonly<{
  known: readonly KnownKey[];
  entries: readonly AccountEntry[];
  /** The day of the account's opening balance, or when it was added. */
  openedOn: LocalDate;
  /** The last day the account is reconciled as of. */
  reconciledOn: LocalDate | null;
  today: LocalDate;
}>;

export function matchStatement(
  rows: readonly StatementRow[],
  context: MatchContext,
): MatchedRow[] {
  const known = new Map(
    context.known.map((k) => [`${k.kind}|${k.key}`, k.entryId]),
  );
  const keys = rowKeys(rows);
  const matches = new Map<number, RowMatch>();
  const used = new Set<string>();
  keys.forEach(({ key }, index) => {
    const entryId = known.get(`${key.kind}|${key.key}`);
    if (entryId === undefined) return;
    if (entryId === null) {
      matches.set(index, {
        kind: 'left-out',
        reason: 'undone',
        includable: true,
      });
    } else {
      matches.set(index, { kind: 'imported', entryId });
      used.add(entryId);
    }
  });

  const open = rows.flatMap((row, index) => {
    if (matches.has(index)) return [];
    const reason: LeftOutReason | null =
      row.amount.amountMinor === 0
        ? 'zero'
        : row.date > context.today
          ? 'future'
          : null;
    if (reason !== null) {
      matches.set(index, { kind: 'left-out', reason, includable: false });
      return [];
    }
    return [{ index, date: row.date, amountMinor: row.amount.amountMinor }];
  });

  // An entry that already has a key of a row's kind is another transaction
  // of the bank's, however alike.
  const candidates = context.entries.filter((e) => !used.has(e.id));
  const pairs = pairByDate(open, candidates, (r, e) => {
    const index = open[r]?.index ?? -1;
    const kind = keys[index]?.key.kind;
    return kind !== undefined && candidates[e]?.keys.has(kind) === false;
  });

  return rows.map((row, index): MatchedRow => {
    const { key, repeatedId } = keys[index] ?? {
      key: { kind: 'print', key: fingerprint(row, 1) } as const,
      repeatedId: false,
    };
    const done = matches.get(index);
    if (done !== undefined) return { key, match: done };
    const entryId = pairs.get(index);
    if (entryId !== undefined) {
      return { key, match: { kind: 'probable', entryId } };
    }
    const reason: LeftOutReason | null = repeatedId
      ? 'repeated-id'
      : row.date < context.openedOn
        ? 'before-opening'
        : context.reconciledOn !== null && row.date <= context.reconciledOn
          ? 'reconciled'
          : null;
    return {
      key,
      match:
        reason === null
          ? { kind: 'new' }
          : { kind: 'left-out', reason, includable: true },
    };
  });
}
