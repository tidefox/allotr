import {
  currencies,
  currencyCode,
  formatMoneyInput,
  localDate,
  money,
  moneyToDecimal,
  parsedLineSchema,
  type LocalDate,
} from '@allotr/shared';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { LineContext } from './draft.ts';
import { parseLine } from './parse.ts';
import { context } from './testing.ts';

// Whatever is typed, the answer is well formed; and whatever the user has,
// writing it down and reading it back gives the same thing.

const words = [
  ...['-12.50', '+4000', '=300', '-', '+', '=', '−1,234.50', '-€45', '- 45'],
  ...['food', 'eating', 'out', 'home', 'office', 'coffee', 'salary', 'pen'],
  ...['bean', 'fod', 'EUR', 'usd', 'today', 'yday', '28/08', '1/13', '31/02'],
  ...['08:15', '8:1', '@card', '@', '@eur-wallet', '@nope', '#trip', '#late'],
  ...[
    'nights',
    '#',
    '!outside',
    '!out',
    '!spread',
    '!today',
    'owe:alex',
    'owe:',
    'owe:mia',
    '30',
  ],
  ...['20', '0', '49.20', '$5', '-5', 'main>card', '>', 'main', 'from:alex'],
  ...[
    '//',
    '// note',
    'lend:alex',
    'bal',
    '?',
    'قهوة',
    '\u200f-12',
    '☕️',
    '\n',
  ],
];

/** Lines like people type, and lines nobody would. */
const lineArb = fc.oneof(
  {
    weight: 4,
    arbitrary: fc
      .array(fc.constantFrom(...words), { maxLength: 12 })
      .chain((parts) =>
        fc.constantFrom(' ', '  ', '\t', '').map((gap) => parts.join(gap)),
      ),
  },
  { weight: 2, arbitrary: fc.string({ unit: 'binary', maxLength: 200 }) },
  { weight: 1, arbitrary: fc.string({ unit: 'grapheme', maxLength: 80 }) },
  {
    weight: 1,
    arbitrary: fc
      .array(fc.integer({ min: 0, max: 0xffff }), { maxLength: 60 })
      // Lone surrogates included.
      .map((units) => String.fromCharCode(...units)),
  },
);

const localeArb = fc.constantFrom(
  'en-US',
  'de-DE',
  'fr-FR',
  'de-CH',
  'hi-IN',
  'ar-EG',
  'th-TH-u-nu-thai',
  'ja-JP',
);
const contextArb: fc.Arbitrary<LineContext> = fc
  .record({
    locale: localeArb,
    entryTimes: fc.constantFrom('off', 'optional', 'prefill-now'),
    defaultAccountId: fc.constantFrom(null, 'main', 'yen jar', 'dinar box'),
    defaultCurrency: fc.constantFrom('USD', 'EUR', 'JPY').map(currencyCode),
  })
  .map((overrides) => ({ ...context, ...overrides }));

const read = (line: string, overrides: Partial<LineContext> = {}) =>
  parseLine(line, { ...context, ...overrides });

describe('any line', () => {
  it('gives a well-formed answer, the same every time', async () => {
    await fc.assert(
      fc.property(lineArb, contextArb, (line, ctx) => {
        const result = parseLine(line, ctx);
        expect(parsedLineSchema.parse(result)).toEqual(result);
        expect(parseLine(line, ctx)).toEqual(result);
      }),
      { numRuns: 1500 },
    );
  });

  it('has every position inside the line, around the text it names', async () => {
    await fc.assert(
      fc.property(lineArb, contextArb, (line, ctx) => {
        const { pieces, problems, unknown } = parseLine(line, ctx);
        for (const { start, end } of [...pieces, ...problems, ...unknown]) {
          expect(start).toBeLessThan(end);
          expect(end).toBeLessThanOrEqual(line.length);
        }
        for (const { text, start, end } of [...problems, ...unknown]) {
          expect(line.slice(start, end)).toBe(text);
        }
        // Understood pieces never share a character.
        pieces.reduce((before, { start, end }) => {
          expect(start).toBeGreaterThanOrEqual(before);
          return end;
        }, 0);
      }),
      { numRuns: 1500 },
    );
  });

  it('is ready only when the entry can be recorded as it stands', async () => {
    await fc.assert(
      fc.property(lineArb, contextArb, (line, ctx) => {
        const r = parseLine(line, ctx);
        if (r.status !== 'ready') return;
        expect([r.problems, r.missing, r.unknown]).toEqual([[], [], []]);
        expect(r.date).not.toBeNull();
        expect(r.amount?.amountMinor).toBeGreaterThan(0);
        expect(r.amount?.currency).toBe(r.account?.currency);
        if (r.kind === 'transfer') {
          expect(r.toAccount?.id).not.toBe(r.account?.id);
          expect(r.received?.currency ?? r.amount?.currency).toBe(
            r.toAccount?.currency,
          );
        } else if (r.lines.length > 0) {
          expect(r.category).toBeNull();
          expect(r.unassigned?.amountMinor).toBe(0);
        } else {
          expect(r.category).not.toBeNull();
        }
        if (r.people.length > 0) {
          const owed = r.people.reduce(
            (sum, { amount }) => sum + (amount?.amountMinor ?? 0),
            r.ownShare?.amountMinor ?? 0,
          );
          expect(owed).toBe(r.amount?.amountMinor);
        }
      }),
      { numRuns: 3000 },
    );
  });

  it('suggests only text that is right in the same place', async () => {
    await fc.assert(
      fc.property(lineArb, contextArb, (line, ctx) => {
        const { problems } = parseLine(line, ctx);
        for (const { code, start, end, suggestion } of problems) {
          // A removed word can join its neighbours into something else, and
          // a sign may be one of several things wrong with a number.
          if (suggestion === null || suggestion === '') continue;
          const fixed = line.slice(0, start) + suggestion + line.slice(end);
          const again = parseLine(fixed, ctx).problems;
          expect(
            again.filter((p) => p.code === code && p.start === start),
          ).toEqual([]);
        }
      }),
      { numRuns: 1500 },
    );
  });
});

describe('what the user has', () => {
  const amountArb = fc
    .tuple(
      fc.integer({ min: 1, max: 10_000_000_000 }),
      fc.constantFrom(...currencies.map(({ code }) => code)),
    )
    .map(([minor, code]) => money(minor, code));

  it('reads back any amount in any currency and locale', async () => {
    await fc.assert(
      fc.property(amountArb, localeArb, (amount, locale) => {
        const account = { id: 'any', name: 'Any', currency: amount.currency };
        const ctx = { locale, accounts: [account], defaultAccountId: 'any' };
        const typed = formatMoneyInput(amount, locale);
        expect(read(`-${typed} food`, ctx).amount).toEqual(amount);
        const plain = moneyToDecimal(amount);
        const code = read(`-${plain} ${amount.currency} food`, ctx);
        // 1.234 may be a thousand where the dot groups digits; then it asks.
        if (code.amount === null) {
          expect(code.problems[0]?.code).toBe('ambiguous-number');
        } else expect(code.amount).toEqual(amount);
      }),
      { numRuns: 1000 },
    );
  });

  it('keeps the foreign price and the charged amount apart', async () => {
    await fc.assert(
      fc.property(amountArb, amountArb, (price, charged) => {
        fc.pre(price.currency !== charged.currency);
        const account = { id: 'any', name: 'Any', currency: charged.currency };
        const line = `-${moneyToDecimal(price)} ${price.currency} food @any ${moneyToDecimal(charged)}`;
        const result = read(line, { accounts: [account] });
        expect(result.status).toBe('ready');
        expect(result.amount).toEqual(charged);
        expect(result.foreignAmount).toEqual(price);
      }),
    );
  });

  it('reads back any date with its year, and any time', async () => {
    const dateArb = fc
      .date({
        min: new Date('1990-01-01T00:00:00Z'),
        max: new Date('2090-12-31T00:00:00Z'),
        noInvalidDate: true,
      })
      .map((date): LocalDate => localDate(date.toISOString().slice(0, 10)));
    const two = (n: number) => String(n).padStart(2, '0');
    await fc.assert(
      fc.property(dateArb, fc.nat(23), fc.nat(59), (date, hour, minute) => {
        const typed = date.split('-').reverse().join('/');
        const time = `${two(hour)}:${two(minute)}`;
        const result = read(`-5 food ${typed} ${time}`);
        expect(result.status).toBe('ready');
        expect([result.date, result.time]).toEqual([date, time]);
      }),
    );
  });

  it('reads a date without a year as a day of this year, or asks', async () => {
    await fc.assert(
      fc.property(fc.integer({ min: 1, max: 365 }), (day) => {
        const date = new Date(Date.UTC(2026, 0, day)).toISOString();
        const typed = `${date.slice(8, 10)}/${date.slice(5, 7)}`;
        const result = read(`-5 food ${typed}`);
        if (date.slice(0, 10) <= context.today) {
          expect(result.date).toBe(date.slice(0, 10));
        } else expect(result.problems[0]?.code).toBe('ambiguous-date');
      }),
    );
  });

  it('finds every account, category and tag by its full name', async () => {
    const { accounts, categories, tags } = context;
    await fc.assert(
      fc.property(
        fc.constantFrom(...accounts),
        fc.constantFrom(...categories.filter((c) => c.kind === 'expense')),
        fc.constantFrom(...tags),
        fc.func(fc.boolean()),
        (account, category, tag, upper) => {
          const spell = (name: string) =>
            Array.from(name, (c, i) =>
              upper(i) ? c.toUpperCase() : c.toLowerCase(),
            ).join('');
          const line = `-5 ${spell(category.name)} @${spell(account.name)} #${spell(tag.name)}`;
          const result = read(line);
          expect(result.status).toBe('ready');
          expect(result.account).toMatchObject({
            id: account.id,
            match: 'name',
          });
          expect(result.category).toMatchObject({
            id: category.id,
            match: 'name',
          });
          expect(result.tags).toEqual([
            { id: tag.id, name: tag.name, match: 'name' },
          ]);
        },
      ),
    );
  });
});
