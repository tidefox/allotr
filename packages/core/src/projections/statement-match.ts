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
  /** The days of the rows it has keys for in this account, by kind. */
  keys: ReadonlyMap<KeyKind, readonly LocalDate[]>;
}>;

export type RowMatch = Readonly<
  | { kind: 'new' }
  /** Imported before. */
  | { kind: 'imported'; entryId: string }
  /**
   * An entry looks to be this row. `changed`: it was tied to a row the file
   * should hold and does not, so the bank words or numbers it otherwise now.
   */
  | { kind: 'probable'; entryId: string; changed: boolean }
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
 * `dayOf` is the day an entry counts as for a row, or null to keep them apart.
 */
export function pairByDate<
  E extends Readonly<{ id: string; date: LocalDate; amountMinor: number }>,
>(
  rows: readonly Readonly<{
    index: number;
    date: LocalDate;
    amountMinor: number;
  }>[],
  entries: readonly E[],
  dayOf: (row: number, entry: E) => LocalDate | null = (_, e) => e.date,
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
      const day = dayOf(r, entry);
      if (day === null) continue;
      const distance = Math.abs(daysBetween(row.date, day));
      if (distance <= STATEMENT_MATCH_DAYS) {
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

  // A key this file does not hold, for a day the file covers, is a row the
  // bank has changed: its entry may be one of the rows left. A key for a day
  // outside the file is another transaction, however alike. On the file's
  // first and last day only a row of that day can be the changed one.
  const dates = rows.map((row) => row.date).sort();
  const first = dates[0] ?? context.today;
  const last = dates.at(-1) ?? context.today;
  const candidates = context.entries.filter((e) => !used.has(e.id));
  const changed = new Set<number>();
  const pairs = pairByDate(open, candidates, (r, entry) => {
    const index = open[r]?.index ?? -1;
    const kind = keys[index]?.key.kind;
    const row = rows[index];
    if (kind === undefined || row === undefined) return null;
    const keyed = entry.keys.get(kind);
    if (keyed === undefined) return entry.date;
    // Measured from the row the key came from: the entry may have moved.
    let nearest: LocalDate | null = null;
    for (const day of keyed) {
      if (day < first || day > last) continue;
      // The file may hold only part of its first and last day.
      if ((day === first || day === last) && day !== row.date) continue;
      if (
        nearest === null ||
        Math.abs(daysBetween(row.date, day)) <
          Math.abs(daysBetween(row.date, nearest))
      ) {
        nearest = day;
      }
    }
    return nearest;
  });
  const byId = new Map(candidates.map((e) => [e.id, e]));
  for (const [index, entryId] of pairs) {
    const kind = keys[index]?.key.kind;
    if (kind !== undefined && byId.get(entryId)?.keys.has(kind) === true) {
      changed.add(index);
    }
  }

  return rows.map((row, index): MatchedRow => {
    const { key, repeatedId } = keys[index] ?? {
      key: { kind: 'print', key: fingerprint(row, 1) } as const,
      repeatedId: false,
    };
    const done = matches.get(index);
    if (done !== undefined) return { key, match: done };
    const entryId = pairs.get(index);
    if (entryId !== undefined) {
      const match = {
        kind: 'probable' as const,
        entryId,
        changed: changed.has(index),
      };
      return { key, match };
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
