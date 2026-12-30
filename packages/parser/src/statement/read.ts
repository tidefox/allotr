import {
  minorUnit,
  money,
  statementLimits,
  type CsvMapping,
  type CurrencyCode,
  type DateOrder,
  type DecimalMark,
  type Money,
  type StatementLineError,
  type StatementRow,
} from '@allotr/shared';
import { readCsv } from './csv.ts';
import { decodeStatement } from './decode.ts';
import { readOfx } from './ofx.ts';
import { readQif } from './qif.ts';
import { StatementError, type RawRow, type StatementRead } from './types.ts';
import { dateOrderOf, decimalMarkOf, readAmount, readDate } from './values.ts';

// Reads a statement file (docs/domain.md "Statement import"). Pure: the
// bytes, the account's currency and the user's choices go in; rows, the
// lines that could not be read and what has to be asked come out.

export type ReadOptions = Readonly<{
  /** The account's. A file that says another is refused. */
  currency: CurrencyCode;
  mapping?: CsvMapping | undefined;
  dateOrder?: DateOrder | undefined;
  decimalMark?: DecimalMark | undefined;
  /** What was chosen for a CSV with these columns before. */
  saved?: (columnsKey: string) =>
    | Readonly<{
        mapping: CsvMapping;
        dateOrder?: DateOrder | undefined;
        decimalMark?: DecimalMark | undefined;
      }>
    | undefined;
}>;

export function formatOf(text: string): 'csv' | 'ofx' | 'qif' {
  const head = text.slice(0, 2000).trimStart();
  if (
    head.startsWith('OFXHEADER') ||
    head.startsWith('<OFX') ||
    (head.startsWith('<?') && text.slice(0, 2000).includes('OFX'))
  ) {
    return 'ofx';
  }
  if (/^!(?:type|account|option|clear)/i.test(head)) return 'qif';
  return 'csv';
}

// Printable text on one line: control characters and runs of space go.
function tidy(text: string): string {
  return text
    .replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ')
    .trim()
    .slice(0, statementLimits.description)
    .toWellFormed()
    .trim();
}

const inMarks = new Set(['cr', 'c', 'credit']);
const outMarks = new Set(['dr', 'd', 'db', 'debit']);

function amountOf(
  raw: RawRow['amount'],
  currency: CurrencyCode,
  mark: DecimalMark,
  flip: boolean,
): Money | string {
  if (raw.kind === 'inOut') {
    if (raw.in === '' && raw.out === '') return 'The row has no amount.';
    const read = (text: string) =>
      text === '' ? money(0, currency) : readAmount(text, currency, mark);
    const into = read(raw.in);
    const out = read(raw.out);
    if (typeof into === 'string') return into;
    if (typeof out === 'string') return out;
    if (into.amountMinor !== 0 && out.amountMinor !== 0) {
      return 'The row has both money in and money out.';
    }
    // The column says the direction, so a sign in it does not.
    return money(
      Math.abs(into.amountMinor) - Math.abs(out.amountMinor),
      currency,
    );
  }
  if (raw.text === '') return 'The row has no amount.';
  const amount = readAmount(raw.text, currency, mark);
  if (typeof amount === 'string') return amount;
  if (raw.kind === 'marker') {
    const marker = raw.marker.toLowerCase();
    if (!inMarks.has(marker) && !outMarks.has(marker)) {
      return 'The row does not say debit or credit.';
    }
    const size = Math.abs(amount.amountMinor);
    return money(outMarks.has(marker) ? -size : size, currency);
  }
  return flip ? money(-amount.amountMinor, currency) : amount;
}

const amountTexts = (raw: RawRow['amount']): string[] =>
  raw.kind === 'inOut' ? [raw.in, raw.out] : [raw.text];

export function readStatement(
  bytes: Uint8Array,
  options: ReadOptions,
): StatementRead {
  if (bytes.length > statementLimits.bytes) {
    throw new StatementError(
      'statement_too_large',
      'The file is larger than 2 MB. Choose a shorter period.',
    );
  }
  const { text } = decodeStatement(bytes);
  if (text.slice(0, 4096).includes('\0')) {
    throw new StatementError(
      'statement_not_text',
      'This is not a text file. Choose the CSV, OFX or QIF file your bank offers.',
    );
  }
  if (text.trim() === '') {
    throw new StatementError('statement_empty', 'The file is empty.');
  }
  const format = formatOf(text);
  const { currency } = options;
  let raw: RawRow[];
  let errors: StatementLineError[] = [];
  let csv: StatementRead['csv'] = null;
  let currencies: string[] = [];
  let closing: Readonly<{ amount: string; date: string }> | null = null;
  let flip = false;
  let { dateOrder: givenOrder, decimalMark: givenMark } = options;
  if (format === 'ofx') {
    ({ rows: raw, currencies, closing } = readOfx(text));
  } else if (format === 'qif') {
    raw = readQif(text);
  } else {
    let saved: ReturnType<NonNullable<ReadOptions['saved']>>;
    const read = readCsv(text, options.mapping, (key) => {
      saved = options.saved?.(key);
      return saved?.mapping;
    });
    ({ rows: raw, errors, currencies } = read);
    csv = read.info;
    flip = csv.mapping.flip;
    saved ??= options.saved?.(csv.columnsKey);
    givenOrder ??= saved?.dateOrder;
    givenMark ??= saved?.decimalMark;
  }
  const other = currencies.find((c) => c !== currency);
  if (other !== undefined) {
    throw new StatementError(
      'statement_currency',
      `The file is in ${other.slice(0, 10)}, but the account is in ${currency}. Choose an account in the file's currency.`,
    );
  }

  const questions: StatementRead['questions'] = [];
  // OFX writes dates one way and allows either mark, without grouping.
  const order =
    format === 'ofx'
      ? { order: null, ask: false }
      : dateOrderOf(
          raw.map((r) => r.date),
          givenOrder,
        );
  if (order.ask) questions.push('dateOrder');
  const mark =
    format === 'ofx'
      ? { mark: null, ask: false }
      : decimalMarkOf(
          raw.flatMap((r) => amountTexts(r.amount)),
          currency,
          minorUnit(currency) === 0,
          givenMark,
        );
  if (mark.ask) questions.push('decimalMark');

  const rows: StatementRow[] = [];
  if (questions.length === 0) {
    for (const item of raw) {
      const date = readDate(item.date.replace("'", '/'), order.order);
      let value = item.amount;
      let decimal = mark.mark ?? '.';
      if (format === 'ofx' && value.kind === 'signed') {
        value = { kind: 'signed', text: value.text.replace(',', '.') };
        decimal = '.';
      }
      const amount = amountOf(value, currency, decimal, flip);
      if (date === null) {
        errors.push({ line: item.line, reason: 'The date cannot be read.' });
      } else if (typeof amount === 'string') {
        errors.push({ line: item.line, reason: amount });
      } else {
        rows.push({
          line: item.line,
          date,
          amount,
          description: tidy(item.description),
          ...(item.bankId === undefined ? {} : { bankId: item.bankId }),
        });
      }
    }
  }
  if (rows.length === 0 && errors.length === 0 && questions.length === 0) {
    throw new StatementError(
      'statement_empty',
      'The file has no transactions.',
    );
  }

  let stated: StatementRead['closing'] = null;
  if (closing !== null) {
    const on = readDate(closing.date, null);
    const amount = readAmount(closing.amount.replace(',', '.'), currency, '.');
    if (on !== null && typeof amount !== 'string') stated = { on, amount };
  }
  errors.sort((a, b) => a.line - b.line);
  return {
    format,
    rows,
    errors,
    questions,
    csv,
    dateOrder: order.order,
    decimalMark: mark.mark,
    closing: stated,
  };
}
