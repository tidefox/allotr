import {
  currencyForSymbol,
  formatMoneyInput,
  isTypedNumber,
  readTypedAmount,
  type CurrencyCode,
  type LineNotice,
  type LineProblem,
  type LineProblemCode,
  type LocalDate,
  type LocalTime,
  type MissingField,
  type Money,
  type ParsedLine,
  type ParsedPiece,
  type PieceField,
} from '@allotr/shared';
import { indexNames, type NameIndex, type Named } from './names.ts';
import type { Token } from './tokens.ts';

/** An open account of the user. */
export type LineAccount = Named & Readonly<{ currency: CurrencyCode }>;

/** A category that has not been merged away. */
export type LineCategory = Named &
  Readonly<{
    kind: 'expense' | 'income' | 'transfer';
    defaultAccountId: string | null;
  }>;

/** Everything a line is read against. The parser has no clock and no I/O. */
export type LineContext = Readonly<{
  /** The user's calendar day and wall-clock time. */
  today: LocalDate;
  now: LocalTime;
  locale: string;
  defaultCurrency: CurrencyCode;
  /** The `entryTimes` setting. */
  entryTimes: 'off' | 'optional' | 'prefill-now';
  accounts: readonly LineAccount[];
  categories: readonly LineCategory[];
  tags: readonly Named[];
  /** Names from earlier IOUs. */
  people: readonly string[];
  /** The account for a line that names none. */
  defaultAccountId: string | null;
}>;

/** A line being read: the answer so far and what it is read against. */
export type Draft = {
  readonly line: string;
  /** Just past the last visible character, or after it when a space follows. */
  readonly end: number;
  readonly context: LineContext;
  readonly accounts: NameIndex<LineAccount>;
  readonly tags: NameIndex<Named>;
  readonly people: NameIndex<Named>;
  readonly result: ParsedLine;
};

export const maxProblems = 20;

export function emptyLine(): ParsedLine {
  return {
    status: 'empty',
    form: null,
    kind: null,
    amount: null,
    foreignAmount: null,
    account: null,
    toAccount: null,
    received: null,
    category: null,
    lines: [],
    unassigned: null,
    people: [],
    ownShare: null,
    date: null,
    time: null,
    tags: [],
    note: null,
    funding: null,
    spread: null,
    pieces: [],
    missing: [],
    problems: [],
    notices: [],
    unknown: [],
  };
}

export function newDraft(
  line: string,
  end: number,
  context: LineContext,
): Draft {
  return {
    line,
    end,
    context,
    accounts: indexNames(context.accounts),
    tags: indexNames(context.tags),
    people: indexNames(context.people.map((name) => ({ id: name, name }))),
    result: emptyLine(),
  };
}

export type Span = Readonly<{ start: number; end: number }>;

/** Whether the user may still be typing this word. */
export const atEnd = (draft: Draft, span: Span) => span.end === draft.end;

export function addProblem(
  draft: Draft,
  code: LineProblemCode,
  span: Span,
  suggestion: string | null = null,
  candidates: LineProblem['candidates'] = [],
): void {
  const { start, end } = span;
  draft.result.problems.push({
    code,
    text: draft.line.slice(start, end),
    start,
    end,
    suggestion,
    candidates,
  });
}

export function addPiece(draft: Draft, field: PieceField, span: Span): void {
  const piece: ParsedPiece = { field, start: span.start, end: span.end };
  draft.result.pieces.push(piece);
}

export function addMissing(draft: Draft, field: MissingField): void {
  if (!draft.result.missing.includes(field)) draft.result.missing.push(field);
}

export function addNotice(draft: Draft, notice: LineNotice): void {
  if (!draft.result.notices.includes(notice)) draft.result.notices.push(notice);
}

export function addUnknown(draft: Draft, span: Span): void {
  const { start, end } = span;
  draft.result.unknown.push({ text: draft.line.slice(start, end), start, end });
}

/** Unknown or shared names: the problem with everything it may have meant. */
export function named(
  items: readonly Named[],
  sigil = '',
): LineProblem['candidates'] {
  return items
    .slice(0, 5)
    .map(({ id, name }) => ({ text: `${sigil}${name}`, id }));
}

// ---------------------------------------------------------------- numbers

/** A number as typed, inside a token that may also have a sign or symbol. */
export type TypedNumber = Readonly<{
  digits: string;
  /** What stays around the digits when they are corrected. */
  prefix: string;
  suffix: string;
  /** The whole token. */
  token: Token;
  /** A sign or symbol the grammar does not have there. */
  extra?: 'sign-not-allowed' | 'symbol-not-allowed';
}>;

/**
 * The number a token is, or null. A sign or a currency symbol in front of it
 * is noticed here and refused when the number is read.
 */
export function numberIn(token: Token): TypedNumber | null {
  const bare = { prefix: '', suffix: '', token };
  if (isTypedNumber(token.text)) return { ...bare, digits: token.text };
  const match = /^([+\-−]?)(\p{Sc}?)([^\p{L}]+)$/u.exec(token.text);
  const [, sign = '', symbol = '', digits = ''] = match ?? [];
  if (sign + symbol === '' || !isTypedNumber(digits)) return null;
  const extra = sign === '' ? 'symbol-not-allowed' : 'sign-not-allowed';
  return { ...bare, digits, extra };
}

/** The number the user probably meant, spelled so that it can be read. */
function repairedNumber(
  digits: string,
  currency: CurrencyCode,
  locale: string,
): string | null {
  const commas = digits.split(',').length - 1;
  const fixes = [
    digits.replace(/[.,]$/, ''),
    digits.replace(/^[.,]/, '0.'),
    // A decimal comma where the locale writes a point.
    ...(commas === 1 && /,\d{1,2}$/.test(digits)
      ? [digits.replace(',', '.')]
      : []),
  ];
  return (
    fixes.find(
      (fix) => fix !== digits && readTypedAmount(fix, currency, locale).ok,
    ) ?? null
  );
}

/**
 * Reads a number as money in a currency, or records why it cannot be read.
 * A separator or a zero that ends the line is a number still being typed.
 */
export function readNumber(
  draft: Draft,
  typed: TypedNumber,
  currency: CurrencyCode,
  missing: MissingField,
): Money | null {
  const { locale } = draft.context;
  const { token, extra } = typed;
  if (extra !== undefined) addProblem(draft, extra, token, typed.digits);
  const typing = atEnd(draft, token) && typed.suffix === '';
  const digits =
    typing && /\p{Nd}[.,٫]$/u.test(typed.digits)
      ? typed.digits.slice(0, -1)
      : typed.digits;
  const spelled = (number: string) => `${typed.prefix}${number}${typed.suffix}`;

  const reading = readTypedAmount(digits, currency, locale);
  if (reading.ok) {
    if (reading.amount.amountMinor > 0) return reading.amount;
    if (typing) addMissing(draft, missing);
    else addProblem(draft, 'zero-amount', token);
    return null;
  }
  if (reading.reason === 'ambiguous') {
    const readings = reading.readings.map((amount) => ({
      text: spelled(formatMoneyInput(amount, locale)),
      id: null,
    }));
    addProblem(
      draft,
      'ambiguous-number',
      token,
      readings[0]?.text ?? null,
      readings,
    );
    return null;
  }
  const code = (
    {
      invalid: 'invalid-number',
      'too-many-decimals': 'too-many-decimals',
      'too-large': 'amount-too-large',
    } as const
  )[reading.reason];
  const fixed = repairedNumber(typed.digits, currency, locale);
  addProblem(draft, code, token, fixed === null ? null : spelled(fixed));
  return null;
}

/** Adds up positive amounts exactly; the sum may pass the money range. */
export const sumOf = (amounts: readonly (Money | null)[]): bigint =>
  amounts.reduce((sum, m) => sum + BigInt(m?.amountMinor ?? 0), 0n);

/** The currency of a typed symbol, or null after recording the problem. */
export function readSymbol(
  draft: Draft,
  typed: TypedNumber,
  symbol: string,
  sign: string,
  accountCurrency: CurrencyCode | null,
): CurrencyCode | null {
  const { locale, defaultCurrency } = draft.context;
  const reading = currencyForSymbol(symbol, locale, [
    defaultCurrency,
    ...(accountCurrency === null ? [] : [accountCurrency]),
  ]);
  if (reading.kind === 'currency') return reading.currency;
  if (reading.kind === 'unknown') {
    // Repeated signs are the usual reason: --12.
    const signs = /^[+\-−–—]+$/.test(symbol);
    addProblem(
      draft,
      'unknown-symbol',
      typed.token,
      signs ? `${sign}${typed.digits}` : null,
    );
    return null;
  }
  const readings = reading.currencies.slice(0, 5).map((code) => ({
    text: `${sign}${typed.digits} ${code}`,
    id: null,
  }));
  addProblem(
    draft,
    'ambiguous-symbol',
    typed.token,
    readings[0]?.text ?? null,
    readings,
  );
  return null;
}
