import {
  currencies,
  currencyCode,
  minorUnit,
  type CurrencyCode,
} from './currency.ts';
import { MoneyError } from './errors.ts';
import { moneyFromDecimal, type Money } from './money.ts';
import { parseMoney } from './parse.ts';

// Amounts and currency symbols as typed in a command line (docs/grammar.md).

export type TypedAmount =
  | Readonly<{ ok: true; amount: Money }>
  | Readonly<{
      ok: false;
      reason: 'invalid' | 'too-many-decimals' | 'too-large' | 'ambiguous';
      /** Every reading of an ambiguous number. */
      readings: readonly Money[];
    }>;

/** The digits and separators a typed number may have; no sign or symbol. */
const NUMBER = /^[\p{Nd}.,'’٫٬\u00a0\u202f]+$/u;
const PLAIN = /^\d+(?:\.(\d+))?$/;

export function isTypedNumber(text: string): boolean {
  return NUMBER.test(text) && /\p{Nd}/u.test(text);
}

function attempt(read: () => Money): Money | MoneyError {
  try {
    return read();
  } catch (error) {
    if (error instanceof MoneyError) return error;
    throw error;
  }
}

function sameAmount(a: Money, b: Money | MoneyError | null): boolean {
  return (
    b !== null && !(b instanceof MoneyError) && a.amountMinor === b.amountMinor
  );
}

/**
 * Reads an unsigned number both as the grammar writes it (`12.50` in every
 * locale) and as the user's locale does (`12,50` or `1.234,50` in de-DE).
 * When both work and differ, as `1.234` KWD does in de-DE, it is ambiguous
 * and the caller must ask. Unlike `parseMoney`, spare zeros are refused:
 * `1.000` USD in en-US is as likely a thousand as a dollar.
 */
export function readTypedAmount(
  text: string,
  currency: string,
  locale: string,
): TypedAmount {
  const code = currencyCode(currency);
  const fail = (
    reason: 'invalid' | 'too-many-decimals' | 'too-large' | 'ambiguous',
    readings: readonly Money[] = [],
  ): TypedAmount => ({ ok: false, reason, readings });
  if (!isTypedNumber(text)) return fail('invalid');

  const local = attempt(() => parseMoney(text, code, locale));
  const digits = minorUnit(code);
  const isPlain = PLAIN.test(text);
  const spare = (PLAIN.exec(text)?.[1] ?? '').length > digits;
  const plain = isPlain ? attempt(() => moneyFromDecimal(text, code)) : null;
  if (spare) {
    // The locale may still read the dot as grouping: 1.000 is a thousand in
    // de-DE.
    return local instanceof MoneyError || sameAmount(local, plain)
      ? fail('too-many-decimals')
      : { ok: true, amount: local };
  }
  const readings = [plain, local].filter(
    (m): m is Money => m !== null && !(m instanceof MoneyError),
  );
  const [first, second] = readings;
  if (first !== undefined) {
    return second === undefined || second.amountMinor === first.amountMinor
      ? { ok: true, amount: first }
      : fail('ambiguous', readings);
  }
  const codes = [plain, local].map((m) =>
    m instanceof MoneyError ? m.code : null,
  );
  if (codes.includes('money.out_of_range')) return fail('too-large');
  if (codes.includes('money.too_many_decimals')) {
    return fail('too-many-decimals');
  }
  return fail('invalid');
}

export type SymbolReading =
  | Readonly<{ kind: 'currency'; currency: CurrencyCode }>
  | Readonly<{ kind: 'ambiguous'; currencies: readonly CurrencyCode[] }>
  | Readonly<{ kind: 'unknown' }>;

// The symbols docs/grammar.md calls ambiguous. Others that several
// currencies share, such as £, mean the one English writes them for.
const AMBIGUOUS = new Set(['$', '¥', 'kr']);

type Symbols = ReadonlyMap<string, readonly CurrencyCode[]>;
const symbolTables = new Map<string, Symbols>();

function symbolsIn(
  locale: string,
  currencyDisplay: 'symbol' | 'narrowSymbol',
): Symbols {
  const key = `${locale}|${currencyDisplay}`;
  const cached = symbolTables.get(key);
  if (cached !== undefined) return cached;
  const table = new Map<string, CurrencyCode[]>();
  for (const { code } of currencies) {
    const symbol = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: code,
      currencyDisplay,
    })
      .formatToParts(1)
      .find((part) => part.type === 'currency')
      ?.value.replace(/\p{Cf}/gu, '')
      .toLowerCase();
    // A currency without a symbol is written as its code, which is no symbol.
    if (symbol === undefined || symbol === code.toLowerCase()) continue;
    table.set(symbol, [...(table.get(symbol) ?? []), code]);
  }
  symbolTables.set(key, table);
  return table;
}

/**
 * The currency a typed symbol stands for. A symbol several currencies share
 * means the first of `preferred` (the user's default, then the account's)
 * that uses it, and is ambiguous when none does.
 */
export function currencyForSymbol(
  symbol: string,
  locale: string,
  preferred: readonly CurrencyCode[],
): SymbolReading {
  const typed = symbol.toLowerCase();
  const english = symbolsIn('en', 'symbol').get(typed) ?? [];
  const users = [
    ...new Set([
      ...english,
      ...(symbolsIn('en', 'narrowSymbol').get(typed) ?? []),
      ...(symbolsIn(locale, 'symbol').get(typed) ?? []),
      ...(symbolsIn(locale, 'narrowSymbol').get(typed) ?? []),
    ]),
  ];
  const [only, second] = users;
  if (only === undefined) return { kind: 'unknown' };
  if (second === undefined) return { kind: 'currency', currency: only };
  const mine = preferred.find((code) => users.includes(code));
  if (mine !== undefined) return { kind: 'currency', currency: mine };
  const [usual] = english;
  return usual !== undefined && !AMBIGUOUS.has(typed)
    ? { kind: 'currency', currency: usual }
    : { kind: 'ambiguous', currencies: users };
}
