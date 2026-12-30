import {
  isLocalDate,
  moneyFromDecimal,
  MoneyError,
  type CurrencyCode,
  type DateOrder,
  type DecimalMark,
  type LocalDate,
  type Money,
} from '@allotr/shared';

// Dates and amounts as statements write them. Money is read as text into
// minor units; no floating point. Every pattern here is linear.

const months = [
  'jan',
  'feb',
  'mar',
  'apr',
  'may',
  'jun',
  'jul',
  'aug',
  'sep',
  'oct',
  'nov',
  'dec',
];

/** The date part of a cell, split into three fields; null if it is none. */
type DateParts =
  /** Year first: nothing to ask. */
  | Readonly<{ kind: 'ymd'; y: string; m: number; d: number }>
  /** Day and month in an order the cell does not say. */
  | Readonly<{ kind: 'pair'; a: number; b: number; y: string }>
  /** The month is a word. */
  | Readonly<{ kind: 'named'; d: number; m: number; y: string }>;

const compact = /^(\d{4})(\d{2})(\d{2})$/;
const yearFirst = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/;
const yearLast = /^(\d{1,2}) ?[-/.] ?(\d{1,2}) ?(?:[-/.]|') ?(\d{2}|\d{4})$/;
const dayName = /^(\d{1,2})[- .]([A-Za-z]{3,9})\.?[- ,]{1,2}(\d{2}|\d{4})$/;
const nameDay = /^([A-Za-z]{3,9})\.? (\d{1,2}),? (\d{2}|\d{4})$/;
// A time of day after the date is not part of it.
const timeAfter = /(?:T| {1,3})\d{1,2}:\d{2}.*$/;

const monthOf = (name: string): number =>
  months.indexOf(name.slice(0, 3).toLowerCase()) + 1;

export function dateParts(text: string): DateParts | null {
  if (text.length > 60) return null;
  const value = text.trim().replace(timeAfter, '').trim();
  let m = compact.exec(value) ?? yearFirst.exec(value);
  if (m !== null) {
    return { kind: 'ymd', y: m[1] ?? '', m: Number(m[2]), d: Number(m[3]) };
  }
  m = yearLast.exec(value);
  if (m !== null) {
    return { kind: 'pair', a: Number(m[1]), b: Number(m[2]), y: m[3] ?? '' };
  }
  m = dayName.exec(value);
  if (m !== null) {
    const month = monthOf(m[2] ?? '');
    return month === 0
      ? null
      : { kind: 'named', d: Number(m[1]), m: month, y: m[3] ?? '' };
  }
  m = nameDay.exec(value);
  if (m !== null) {
    const month = monthOf(m[1] ?? '');
    return month === 0
      ? null
      : { kind: 'named', d: Number(m[2]), m: month, y: m[3] ?? '' };
  }
  return null;
}

/**
 * What the dates of a file say about their order. `ask` when they do not
 * say it, or say both; `given` is the user's answer and counts only then.
 */
export function dateOrderOf(
  texts: readonly string[],
  given: DateOrder | undefined,
): Readonly<{ order: DateOrder | null; ask: boolean }> {
  let dayFirst = false;
  let monthFirst = false;
  let pairs = 0;
  for (const text of texts) {
    const parts = dateParts(text);
    if (parts?.kind !== 'pair') continue;
    pairs += 1;
    if (parts.a > 12 && parts.b <= 12) dayFirst = true;
    if (parts.b > 12 && parts.a <= 12) monthFirst = true;
  }
  if (pairs === 0) return { order: null, ask: false };
  if (dayFirst && !monthFirst) return { order: 'dmy', ask: false };
  if (monthFirst && !dayFirst) return { order: 'mdy', ask: false };
  if (given === 'dmy' || given === 'mdy') return { order: given, ask: false };
  return { order: null, ask: true };
}

export function readDate(
  text: string,
  order: DateOrder | null,
): LocalDate | null {
  const parts = dateParts(text);
  if (parts === null) return null;
  let d: number;
  let m: number;
  if (parts.kind === 'pair') {
    if (order !== 'dmy' && order !== 'mdy') return null;
    [d, m] = order === 'dmy' ? [parts.a, parts.b] : [parts.b, parts.a];
  } else {
    ({ d, m } = parts);
  }
  const year =
    parts.y.length === 2
      ? String(
          Number(parts.y) < 70
            ? 2000 + Number(parts.y)
            : 1900 + Number(parts.y),
        )
      : parts.y;
  const date = `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return isLocalDate(date) ? date : null;
}

type Written = Readonly<{ negative: boolean; body: string }>;

// Signs, parentheses, currency symbols and codes around the digits.
function peel(text: string, currency: CurrencyCode): Written | null {
  if (text.length > 60) return null;
  let body = text.replace(/\p{Cf}/gu, '').trim();
  let negative = false;
  let signs = 0;
  if (body.startsWith('(') && body.endsWith(')')) {
    body = body.slice(1, -1).trim();
    negative = true;
    signs += 1;
  }
  for (let changed = true; changed;) {
    changed = false;
    const first = body.charAt(0);
    const last = body.charAt(body.length - 1);
    if (first === '-' || first === '−' || first === '+') {
      negative ||= first !== '+';
      signs += 1;
      body = body.slice(1).trim();
      changed = true;
    } else if (last === '-' || last === '−' || last === '+') {
      negative ||= last !== '+';
      signs += 1;
      body = body.slice(0, -1).trim();
      changed = true;
    } else if (/\p{Sc}/u.test(first)) {
      body = body.slice(1).trim();
      changed = true;
    } else if (/\p{Sc}/u.test(last)) {
      body = body.slice(0, -1).trim();
      changed = true;
    } else if (body.toUpperCase().startsWith(currency)) {
      body = body.slice(currency.length).trim();
      changed = true;
    } else if (body.toUpperCase().endsWith(currency)) {
      body = body.slice(0, -currency.length).trim();
      changed = true;
    }
    if (signs > 1) return null;
  }
  return body === '' ? null : { negative, body };
}

const groupSpaces = /[   '’]/g;
const digitsAndMarks = /^[0-9., '’  ]*$/;

/**
 * What one amount says about the decimal mark: `'.'` or `','`, `either`
 * when its one mark could also group thousands, or null when it says
 * nothing.
 */
export function markEvidence(
  text: string,
  currency: CurrencyCode,
): DecimalMark | 'either' | null {
  const written = peel(text, currency);
  if (written === null || !digitsAndMarks.test(written.body)) return null;
  const body = written.body;
  const dot = body.lastIndexOf('.');
  const comma = body.lastIndexOf(',');
  if (dot === -1 && comma === -1) return null;
  if (dot !== -1 && comma !== -1) return dot > comma ? '.' : ',';
  const mark: DecimalMark = dot !== -1 ? '.' : ',';
  const other: DecimalMark = dot !== -1 ? ',' : '.';
  const at = Math.max(dot, comma);
  if (body.indexOf(mark) !== at) return other;
  const after = body.length - at - 1;
  if (after !== 3) return mark;
  // "0.500" and "1234.500" cannot be grouped numbers.
  const before = body.slice(0, at);
  if (before === '0' || before.length > 3) return mark;
  return 'either';
}

/**
 * The decimal mark of a file. `ask` when the amounts do not say it, or say
 * both; `given` is the user's answer and counts only then.
 */
export function decimalMarkOf(
  texts: readonly string[],
  currency: CurrencyCode,
  noDecimals: boolean,
  given: DecimalMark | undefined,
): Readonly<{ mark: DecimalMark | null; ask: boolean }> {
  let dot = false;
  let comma = false;
  let either = false;
  for (const text of texts) {
    const found = markEvidence(text, currency);
    if (found === '.') dot = true;
    else if (found === ',') comma = true;
    else if (found === 'either') either = true;
  }
  if (dot && !comma) return { mark: '.', ask: false };
  if (comma && !dot) return { mark: ',', ask: false };
  if (!dot && !comma && !either) return { mark: '.', ask: false };
  // A currency without decimals: a lone mark can only group, and either
  // answer then reads the same, so there is nothing to ask.
  if (!dot && !comma && noDecimals) {
    const grouped = texts.find((t) => markEvidence(t, currency) === 'either');
    return { mark: grouped?.includes(',') === true ? '.' : ',', ask: false };
  }
  return given === undefined
    ? { mark: null, ask: true }
    : { mark: given, ask: false };
}

function wellGrouped(groups: readonly string[]): boolean {
  return groups.every((group, i) => {
    if (i === 0) return group.length >= 1 && group.length <= 3;
    if (i === groups.length - 1) return group.length === 3;
    return group.length === 2 || group.length === 3;
  });
}

const onlyDigits = /^\d+$/;

/** An amount with its sign, or why it cannot be read. */
export function readAmount(
  text: string,
  currency: CurrencyCode,
  mark: DecimalMark,
): Money | string {
  const written = peel(text, currency);
  const invalid = 'The amount is not a number.';
  if (written === null) return invalid;
  const [integer = '', fraction, ...extra] = written.body.split(mark);
  if (extra.length > 0 || (integer === '' && fraction === undefined)) {
    return invalid;
  }
  const group = mark === '.' ? ',' : '.';
  const groups = integer.replace(groupSpaces, group).split(group);
  if (
    !groups.every(
      (g) => onlyDigits.test(g) || (groups.length === 1 && g === ''),
    ) ||
    (groups.length > 1 && !wellGrouped(groups))
  ) {
    return invalid;
  }
  if (fraction !== undefined && !onlyDigits.test(fraction) && fraction !== '') {
    return invalid;
  }
  const whole = groups.join('') || '0';
  const decimal =
    fraction === undefined || fraction === '' ? whole : `${whole}.${fraction}`;
  try {
    return moneyFromDecimal(
      written.negative ? `-${decimal}` : decimal,
      currency,
    );
  } catch (error) {
    if (error instanceof MoneyError) return error.message;
    throw error;
  }
}
