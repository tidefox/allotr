import {
  currencyCode,
  localDate,
  localTime,
  moneyToDecimal,
  type Money,
  type ParsedLine,
} from '@allotr/shared';
import type { LineContext } from './draft.ts';

// A made-up user for the parser's tests; not exported from the package.

const named = (names: readonly string[]) =>
  names.map((name) => ({ id: name.toLowerCase(), name }));

const account = (name: string, currency = 'USD') => ({
  id: name.toLowerCase(),
  name,
  currency: currencyCode(currency),
});
const category = (
  name: string,
  kind: 'expense' | 'income' | 'transfer' = 'expense',
  defaultAccountId: string | null = null,
) => ({ id: name.toLowerCase(), name, kind, defaultAccountId });

export const context: LineContext = {
  today: localDate('2026-10-15'),
  now: localTime('14:20'),
  locale: 'en-US',
  defaultCurrency: currencyCode('USD'),
  entryTimes: 'optional',
  accounts: [
    account('Main'),
    account('Daily Card'),
    account('Wallet'),
    account('Savings'),
    account('Eur Wallet', 'EUR'),
    account('Yen Jar', 'JPY'),
    account('Dinar Box', 'KWD'),
  ],
  categories: [
    category('Food'),
    category('Groceries'),
    category('Eating out'),
    category('Home'),
    category('Home office'),
    category('Coffee', 'expense', 'wallet'),
    category('Dinner'),
    category('Shoes'),
    category('Transport'),
    category('Travel'),
    category('Pen'),
    category('Salary', 'income'),
    category('Other income', 'income'),
    category('Set aside', 'transfer'),
  ],
  tags: named(['Trip', 'Birthday', 'Late nights']),
  people: ['Alex', 'Sam Lee', 'Priya'],
  defaultAccountId: 'main',
};

/** One case of testdata/golden/parser. */
export type GoldenCase = Readonly<{
  input: string;
  /** Why the case is there, when the input does not say it. */
  why?: string;
  today: string;
  locale?: string;
  defaultCurrency?: string;
  entryTimes?: string;
  /** Null for a user who has not chosen one. */
  defaultAccount?: string | null;
  expect?: unknown;
}>;

export function contextOf(test: GoldenCase): LineContext {
  return {
    ...context,
    today: localDate(test.today),
    locale: test.locale ?? context.locale,
    defaultCurrency: currencyCode(
      test.defaultCurrency ?? context.defaultCurrency,
    ),
    entryTimes: (test.entryTimes ??
      context.entryTimes) as LineContext['entryTimes'],
    defaultAccountId:
      test.defaultAccount === undefined
        ? context.defaultAccountId
        : test.defaultAccount,
  };
}

const text = (m: Money) => `${moneyToDecimal(m)} ${m.currency}`;

/** Leaves out what is empty and writes money as text, to read by eye. */
function compact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(compact);
  if (typeof value !== 'object' || value === null) return value;
  if ('amountMinor' in value) return text(value as Money);
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, v]) => v !== null && !(Array.isArray(v) && v.length === 0))
      .map(([key, v]) => [key, compact(v)]),
  );
}

/**
 * A result as the golden files write it. A name is `name (match)`; pieces and
 * problems are shown by the text at their position, so a wrong position
 * fails the case.
 */
export function golden(line: string, result: ParsedLine): unknown {
  const at = (span: { start: number; end: number }) =>
    line.slice(span.start, span.end);
  const name = (n: { name: string; match: string } | null) =>
    n === null ? null : n.match === 'name' ? n.name : `${n.name} (${n.match})`;
  return compact({
    ...result,
    account: name(result.account),
    toAccount: name(result.toAccount),
    category: name(result.category),
    lines: result.lines.map((l) => ({ ...l, category: name(l.category) })),
    tags: result.tags.map(name),
    pieces: result.pieces.map((p) => `${p.field}: ${at(p)}`),
    problems: result.problems.map((p) => ({
      code: p.code,
      text: at(p),
      suggestion: p.suggestion,
      candidates: p.candidates.map((c) => c.text),
    })),
    unknown: result.unknown.map(at),
  });
}
