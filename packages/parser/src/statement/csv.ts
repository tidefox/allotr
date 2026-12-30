import {
  spellingKey,
  statementLimits,
  type CsvAmount,
  type CsvMapping,
  type StatementLineError,
} from '@allotr/shared';
import type { CsvInfo, RawRow } from './types.ts';
import { StatementError } from './types.ts';
import { dateParts } from './values.ts';

// Comma, semicolon or tab separated values with quoted fields (RFC 4180,
// read leniently). One pass over the text.

export type Delimiter = ',' | ';' | '\t';

type Record_ = Readonly<{ line: number; cells: string[]; error?: string }>;

/** The delimiter most lines agree on, counted outside quotes. */
export function delimiterOf(text: string): Delimiter {
  const candidates: Delimiter[] = [';', '\t', ','];
  const counts = new Map<Delimiter, number[]>(candidates.map((d) => [d, []]));
  let line = new Map<Delimiter, number>();
  let quoted = false;
  let filled = false;
  let lines = 0;
  for (let i = 0; i < text.length && i < 100_000 && lines < 20; i += 1) {
    const c = text[i];
    if (c === '"') quoted = !quoted;
    if (c === '\n' || c === '\r') {
      if (filled) {
        for (const d of candidates) counts.get(d)?.push(line.get(d) ?? 0);
        lines += 1;
      }
      line = new Map();
      filled = false;
      // A quote left open must not hide every line after it.
      quoted = false;
      continue;
    }
    filled = true;
    if (!quoted && (c === ',' || c === ';' || c === '\t')) {
      line.set(c, (line.get(c) ?? 0) + 1);
    }
  }
  if (filled) {
    for (const d of candidates) counts.get(d)?.push(line.get(d) ?? 0);
  }
  let best: Delimiter = ',';
  let score = 0;
  for (const d of candidates) {
    const seen = new Map<number, number>();
    for (const n of counts.get(d) ?? []) {
      if (n > 0) seen.set(n, (seen.get(n) ?? 0) + 1);
    }
    const agreeing = Math.max(0, ...seen.values());
    if (agreeing > score) {
      score = agreeing;
      best = d;
    }
  }
  return best;
}

/**
 * The records of the text. A quoted field that never closes is reported on
 * its line, and reading goes on with the next one.
 */
export function csvRecords(text: string, delimiter: Delimiter): Record_[] {
  const records: Record_[] = [];
  let cells: string[] = [];
  let line = 1;
  let startLine = 1;
  let error: string | undefined;
  // Once one quote has no partner, no later one is looked for: reading on
  // to the end of the file for each would not be linear.
  let quotes = true;
  let i = 0;
  const finish = () => {
    if (cells.some((c) => c.trim() !== '') || error !== undefined) {
      records.push({
        line: startLine,
        cells,
        ...(error === undefined ? {} : { error }),
      });
      if (records.length > statementLimits.rows + 50) {
        throw new StatementError(
          'statement_too_many_rows',
          `The file has more than ${String(statementLimits.rows)} rows. Split it into shorter periods.`,
        );
      }
    }
    cells = [];
    error = undefined;
  };
  while (i <= text.length) {
    let value = '';
    if (quotes && text[i] === '"') {
      let j = i + 1;
      let newlines = 0;
      let closed = false;
      const parts: string[] = [];
      let from = j;
      while (j < text.length) {
        const c = text[j];
        if (c === '"') {
          if (text[j + 1] === '"') {
            parts.push(text.slice(from, j + 1));
            j += 2;
            from = j;
            continue;
          }
          closed = true;
          break;
        }
        if (c === '\n') newlines += 1;
        j += 1;
      }
      if (closed) {
        parts.push(text.slice(from, j));
        value = parts.join('');
        line += newlines;
        i = j + 1;
      } else {
        quotes = false;
        error = 'A quoted field is not closed.';
      }
    }
    let end = i;
    while (end < text.length) {
      const c = text[end];
      if (c === delimiter || c === '\n' || c === '\r') break;
      end += 1;
    }
    value += text.slice(i, end);
    if (value.length > statementLimits.field) {
      error = 'A field is too long.';
      value = '';
    }
    if (cells.length < statementLimits.columns) cells.push(value);
    else
      error = `A row has more than ${String(statementLimits.columns)} columns.`;
    const c = text[end];
    i = end + 1;
    if (c === delimiter) continue;
    finish();
    if (c === '\r' && text[i] === '\n') i += 1;
    line += 1;
    startLine = line;
  }
  return records;
}

const headerWords = {
  date: ['date', 'posted', 'booked', 'booking', 'transaction date'],
  description: [
    'description',
    'details',
    'narrative',
    'payee',
    'memo',
    'merchant',
    'name',
    'text',
    'note',
    'reference',
  ],
  amount: ['amount', 'value'],
  out: ['money out', 'paid out', 'debit', 'withdrawal', 'withdrawals', 'out'],
  in: ['money in', 'paid in', 'credit', 'deposit', 'deposits', 'in'],
  marker: ['type', 'dr/cr', 'cr/dr', 'debit/credit', 'credit/debit', 'd/c'],
  currency: ['currency', 'ccy'],
} as const;

const markers = new Set(['dr', 'cr', 'd', 'c', 'debit', 'credit', 'db']);

const words = (name: string): string =>
  ` ${name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}/]+/gu, ' ')
    .trim()} `;

// The column whose name has one of the words; earlier words win.
function named(
  header: readonly string[],
  list: readonly string[],
  taken: ReadonlySet<number>,
): number | null {
  for (const word of list) {
    const found = header.findIndex(
      (name, i) => !taken.has(i) && words(name).includes(` ${word} `),
    );
    if (found !== -1) return found;
  }
  return null;
}

const looksLikeAmount = (cell: string): boolean => {
  const value = cell.trim();
  return (
    value.length > 0 &&
    value.length < 30 &&
    /\d/.test(value) &&
    /^[-+−( ]{0,3}\p{Sc}?[-+−]? ?[\d.,' ]+\p{Sc}?[-+−) ]{0,3}$/u.test(value) &&
    dateParts(value) === null
  );
};

function share(
  rows: readonly Record_[],
  column: number,
  test: (cell: string) => boolean,
): number {
  let filled = 0;
  let passed = 0;
  for (const row of rows) {
    const cell = (row.cells[column] ?? '').trim();
    if (cell === '') continue;
    filled += 1;
    if (test(cell)) passed += 1;
  }
  return filled === 0 ? 0 : passed / filled;
}

/** A mapping proposed from the column names, else from what is in them. */
export function proposeMapping(
  header: readonly string[],
  data: readonly Record_[],
  columns: number,
): CsvMapping {
  const sample = data.slice(0, 200);
  const all = Array.from({ length: columns }, (_, i) => i);
  const taken = new Set<number>();
  const take = (column: number | null): number | null => {
    if (column !== null) taken.add(column);
    return column;
  };
  const byData = (test: (cell: string) => boolean) =>
    all.find((i) => !taken.has(i) && share(sample, i, test) > 0.7) ?? null;

  const date = take(
    named(header, headerWords.date, taken) ??
      byData((c) => dateParts(c) !== null),
  );
  const marker = take(
    all.find(
      (i) =>
        !taken.has(i) &&
        share(sample, i, (c) => markers.has(c.toLowerCase())) > 0.9,
    ) ?? null,
  );
  const currency = take(named(header, headerWords.currency, taken));
  const out = named(header, headerWords.out, taken);
  const into = named(
    header,
    headerWords.in,
    new Set([...taken, ...(out === null ? [] : [out])]),
  );
  let amount: CsvAmount;
  const signed = named(header, headerWords.amount, taken);
  if (marker === null && out !== null && into !== null) {
    take(out);
    take(into);
    amount = { kind: 'inOut', in: into, out };
  } else {
    const column = take(signed ?? byData(looksLikeAmount)) ?? 0;
    amount =
      marker === null
        ? { kind: 'signed', column }
        : { kind: 'marker', column, marker };
  }
  // A running balance is a number too, but not one to read.
  const balance = named(header, ['balance'], taken);
  take(balance);
  let description = named(header, headerWords.description, taken);
  if (description === null) {
    let longest = 0;
    for (const i of all) {
      if (taken.has(i)) continue;
      const length = sample.reduce(
        (sum, row) => sum + (row.cells[i]?.trim().length ?? 0),
        0,
      );
      if (length > longest) {
        longest = length;
        description = i;
      }
    }
  }
  return {
    hasHeader: header.length > 0,
    date: date ?? 0,
    description,
    amount,
    currency,
    flip: false,
  };
}

const isHeader = (record: Record_): boolean =>
  record.cells.every((c) => dateParts(c) === null) &&
  record.cells.some((c) => /\p{L}/u.test(c));

const columnsOf = (amount: CsvAmount): number[] =>
  amount.kind === 'inOut'
    ? [amount.in, amount.out]
    : amount.kind === 'marker'
      ? [amount.column, amount.marker]
      : [amount.column];

export type CsvRead = Readonly<{
  info: CsvInfo;
  rows: RawRow[];
  errors: StatementLineError[];
  currencies: string[];
}>;

/** `saved` gives the mapping remembered for these columns, if any. */
export function readCsv(
  text: string,
  chosen: CsvMapping | undefined,
  saved: (columnsKey: string) => CsvMapping | undefined,
): CsvRead {
  const delimiter = delimiterOf(text);
  const records = csvRecords(text, delimiter);
  if (records.length === 0) {
    throw new StatementError('statement_empty', 'The file has no rows.');
  }
  // How many columns the table has: what most records have.
  const widths = new Map<number, number>();
  for (const r of records) {
    widths.set(r.cells.length, (widths.get(r.cells.length) ?? 0) + 1);
  }
  const [columns] = [...widths].sort(
    (a, b) => b[1] - a[1] || b[0] - a[0],
  )[0] ?? [0];
  if (columns < 2) {
    throw new StatementError(
      'statement_unknown',
      'This is not a CSV, OFX or QIF statement. Choose the file your bank offers in one of these formats.',
    );
  }
  // Some files put lines about the account above the table.
  let first = records.findIndex((r) => r.cells.length >= columns);
  if (first === -1) first = 0;
  const table = records.slice(first);
  const head = table[0];
  const detected = head !== undefined && isHeader(head);
  const headerCells = detected ? head.cells.map((c) => c.trim()) : [];
  const columnsKey =
    headerCells.length > 0
      ? `h:${headerCells.map((c) => spellingKey(c) ?? '').join('|')}`
      : `n:${String(columns)}:${delimiter}`;
  const remembered = chosen ?? saved(columnsKey);
  const hasHeader = remembered?.hasHeader ?? detected;
  const header = hasHeader && head ? head.cells.map((c) => c.trim()) : [];
  const data = hasHeader ? table.slice(1) : table;
  const mapping = remembered ?? proposeMapping(header, data, columns);

  const errors: StatementLineError[] = records
    .slice(0, first)
    .map((r) => ({ line: r.line, reason: 'Above the table, so not read.' }));
  const rows: RawRow[] = [];
  const currencies = new Set<string>();
  const needed = Math.max(mapping.date, ...columnsOf(mapping.amount));
  for (const record of data) {
    const cell = (i: number | null) =>
      i === null ? '' : (record.cells[i] ?? '').trim();
    if (record.error !== undefined) {
      errors.push({ line: record.line, reason: record.error });
      continue;
    }
    if (record.cells.length <= needed) {
      errors.push({ line: record.line, reason: 'The row is too short.' });
      continue;
    }
    const currency = cell(mapping.currency);
    if (currency !== '') currencies.add(currency.toUpperCase());
    const { amount } = mapping;
    if (rows.length >= statementLimits.rows) {
      throw new StatementError(
        'statement_too_many_rows',
        `The file has more than ${String(statementLimits.rows)} rows. Split it into shorter periods.`,
      );
    }
    rows.push({
      line: record.line,
      date: cell(mapping.date),
      amount:
        amount.kind === 'inOut'
          ? { kind: 'inOut', in: cell(amount.in), out: cell(amount.out) }
          : amount.kind === 'marker'
            ? {
                kind: 'marker',
                text: cell(amount.column),
                marker: cell(amount.marker),
              }
            : { kind: 'signed', text: cell(amount.column) },
      description: cell(mapping.description),
    });
  }
  return {
    info: {
      header,
      columns,
      samples: data.slice(0, 4).map((r) => r.cells.map((c) => c.slice(0, 80))),
      mapping,
      columnsKey,
    },
    rows,
    errors,
    currencies: [...currencies],
  };
}
