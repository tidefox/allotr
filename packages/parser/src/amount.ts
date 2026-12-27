import {
  isCurrencyCode,
  isTypedNumber,
  currencyForSymbol,
  type CurrencyCode,
} from '@allotr/shared';
import {
  addMissing,
  addProblem,
  atEnd,
  readSymbol,
  type Draft,
  type TypedNumber,
} from './draft.ts';
import { joined, type Token } from './tokens.ts';

// `amount := ("+" | "-") [symbol] number [ws code]`, and the same after the
// `=` of a transfer.

export type Head = Readonly<{
  /** Null when no number was typed or it cannot belong to an amount. */
  number: TypedNumber | null;
  symbol: string;
  code: CurrencyCode | null;
  codeToken: Token | null;
  sign: string;
  /** Everything read as the amount, its code included. */
  span: Token;
  /** The token after the amount. */
  next: number;
}>;

const PARTS = /^([^\p{Nd}.,٫]*)([\p{Nd}.,'’٫٬\u00a0\u202f]*)(.*)$/su;

/** The ISO code a word spells, in any case. */
export function codeIn(token: Token | undefined): CurrencyCode | null {
  if (token === undefined || !/^[a-z]{3}$/i.test(token.text)) return null;
  const code = token.text.toUpperCase();
  return isCurrencyCode(code) ? code : null;
}

/**
 * Reads the first word (or two, when a space crept in after the sign).
 * `sign` is what the grammar expects there and `typedSign` what was typed.
 * `isCode` decides whether an ISO code after the number is one: it may also
 * be the name of a category or an account.
 */
export function readHead(
  draft: Draft,
  tokens: readonly Token[],
  typedSign: string,
  sign: string,
  isCode: (index: number) => boolean,
): Head {
  const [first] = tokens;
  const none: Head = {
    number: null,
    symbol: '',
    code: null,
    codeToken: null,
    sign,
    span: first ?? { text: '', start: 0, end: 0 },
    next: 1,
  };
  if (first === undefined) return none;
  const { locale } = draft.context;
  let token = first;
  let next = 1;
  const parts = PARTS.exec(first.text.slice(typedSign.length)) ?? [];
  const [, symbol = '', , suffix = ''] = parts;
  let digits = parts[2] ?? '';
  const isSymbol = (text: string) =>
    text === '' || currencyForSymbol(text, locale, []).kind !== 'unknown';

  if (digits === '' && suffix === '') {
    const second = tokens[1];
    if (!isSymbol(symbol)) {
      addProblem(draft, 'invalid-number', first);
      return none;
    }
    if (second === undefined || !isTypedNumber(second.text)) {
      addMissing(draft, 'amount');
      return none;
    }
    digits = second.text;
    token = joined(draft.line, [first, second]);
    next = 2;
    addProblem(
      draft,
      'space-after-sign',
      token,
      `${sign}${symbol}${second.text}`,
    );
  }

  const number: TypedNumber = {
    digits,
    prefix: `${sign}${symbol}`,
    suffix: '',
    token,
  };
  if (!isTypedNumber(digits)) {
    // "-." is a number about to be typed; "-food" is not one.
    if (atEnd(draft, token) && suffix === '' && isSymbol(symbol)) {
      addMissing(draft, 'amount');
    } else {
      addProblem(draft, 'invalid-number', token);
    }
    return { ...none, next };
  }

  const read: Head = {
    number,
    symbol,
    code: null,
    codeToken: null,
    sign,
    span: token,
    next,
  };
  const glued =
    codeIn({ ...token, text: symbol }) ?? codeIn({ ...token, text: suffix });
  if (glued !== null && (symbol === '' || suffix === '')) {
    addProblem(draft, 'misplaced-currency', token, `${sign}${digits} ${glued}`);
    return { ...read, symbol: '', code: glued };
  }
  if (suffix !== '') {
    // One letter is more likely a unit, as in 12k, than a currency.
    if (symbol === '' && !/^\p{L}$/u.test(suffix) && isSymbol(suffix)) {
      addProblem(
        draft,
        'misplaced-currency',
        token,
        `${sign}${suffix}${digits}`,
      );
      return { ...read, symbol: suffix };
    }
    addProblem(draft, 'invalid-number', token);
    return { ...none, next };
  }

  const codeToken = tokens[next];
  const code = codeIn(codeToken);
  if (codeToken !== undefined && code !== null && isCode(next)) {
    const span = joined(draft.line, [token, codeToken]);
    return { ...read, code, codeToken, span, next: next + 1 };
  }
  return read;
}

/**
 * The currency the amount was typed in: null when it names none, 'unknown'
 * when it names one that cannot be told (the problem is recorded).
 */
export function currencyOf(
  draft: Draft,
  head: Head,
  accountCurrency: CurrencyCode | null,
): CurrencyCode | null | 'unknown' {
  const { number, symbol, code, sign } = head;
  if (number === null) return null;
  if (symbol === '') return code;
  if (code === null) {
    return (
      readSymbol(draft, number, symbol, sign, accountCurrency) ?? 'unknown'
    );
  }
  // "-$45 CAD": the code is exact, and the symbol must be one it uses.
  const reading = currencyForSymbol(symbol, draft.context.locale, [code]);
  if (reading.kind !== 'currency' || reading.currency !== code) {
    addProblem(
      draft,
      'currency-mismatch',
      head.span,
      `${sign}${number.digits} ${code}`,
    );
  }
  return code;
}
