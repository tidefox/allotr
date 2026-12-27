import { currencyCode } from '@allotr/shared';
import { describe, expect, it } from 'vitest';
import { parseLine } from './parse.ts';
import { context } from './testing.ts';

// What the golden cases cannot show: raw positions, ids, and lines that are
// too long or too strange to keep in a file.

const read = (line: string) => parseLine(line, context);

describe('positions', () => {
  it('counts from the start of the line as sent, space included', () => {
    const line = '  -12  fod @card';
    const { pieces, problems } = read(line);
    expect(pieces).toEqual([
      { field: 'amount', start: 2, end: 5 },
      { field: 'account', start: 11, end: 16 },
    ]);
    expect(problems).toEqual([
      {
        code: 'unknown-category',
        text: 'fod',
        start: 7,
        end: 10,
        suggestion: 'Food',
        candidates: [{ text: 'Food', id: 'food' }],
      },
    ]);
  });

  it('counts UTF-16 units, as text fields do', () => {
    const { note, pieces } = read('-5 food // 🍜 with 🥢');
    expect(note).toBe('🍜 with 🥢');
    expect(pieces.at(-1)).toEqual({ field: 'note', start: 8, end: 21 });
  });

  it('leaves direction marks outside the pieces', () => {
    const { status, pieces } = read('\u200f-5\u200f food\u200e');
    expect(status).toBe('ready');
    expect(pieces).toEqual([
      { field: 'amount', start: 1, end: 3 },
      { field: 'category', start: 5, end: 9 },
    ]);
  });
});

describe('names in other scripts', () => {
  it('reads right-to-left names and native digits', () => {
    const result = parseLine('-١٢٫٥٠ قهوة @محفظة // صباح', {
      ...context,
      locale: 'ar-EG',
      accounts: [{ id: 'w', name: 'محفظة', currency: currencyCode('EGP') }],
      categories: [
        { id: 'c', name: 'قهوة', kind: 'expense', defaultAccountId: null },
      ],
    });
    expect(result).toMatchObject({
      status: 'ready',
      amount: { amountMinor: 1250, currency: 'EGP' },
      category: { id: 'c' },
      account: { id: 'w' },
      note: 'صباح',
    });
  });
});

describe('names that two things share', () => {
  it('lists both with their ids and takes neither', () => {
    const { status, category, problems } = parseLine('-5 other', {
      ...context,
      categories: ['one', 'two'].map((id) => ({
        id,
        name: 'Other',
        kind: 'expense',
        defaultAccountId: null,
      })),
    });
    expect([status, category]).toEqual(['invalid', null]);
    expect(problems[0]).toMatchObject({
      code: 'ambiguous-category',
      candidates: [
        { text: 'Other', id: 'one' },
        { text: 'Other', id: 'two' },
      ],
    });
  });
});

describe('a default account that is not open', () => {
  it('is not used', () => {
    const result = parseLine('-5 food', {
      ...context,
      defaultAccountId: 'gone',
    });
    expect(result).toMatchObject({ account: null, missing: ['account'] });
  });
});

describe('what an entry can hold', () => {
  it('takes a note of 500 characters and no more', () => {
    expect(read(`-5 food // ${'n'.repeat(500)}`).status).toBe('ready');
    expect(read(`-5 food // ${'n'.repeat(501)}`).problems).toMatchObject([
      { code: 'too-long' },
    ]);
  });

  it('takes a name of 100 characters and no more', () => {
    const owe = (length: number) => read(`-5 food owe:${'n'.repeat(length)} 1`);
    expect(owe(100).status).toBe('ready');
    expect(owe(101).problems).toMatchObject([{ code: 'too-long' }]);
  });

  it('takes 20 tags and no more', () => {
    const tags = Array.from({ length: 21 }, (_, i) => `t${String(i)}`).map(
      (name) => ({ id: name, name }),
    );
    const line = (count: number) =>
      `-5 food ${tags
        .slice(0, count)
        .map(({ name }) => `#${name}`)
        .join(' ')}`;
    expect(parseLine(line(20), { ...context, tags }).status).toBe('ready');
    expect(parseLine(line(21), { ...context, tags }).problems).toMatchObject([
      { code: 'too-many', text: '#t20' },
    ]);
  });

  it('takes 20 people and no more', () => {
    const owe = (count: number) =>
      `-60 dinner ${Array.from({ length: count }, (_, i) => `owe:p${String(i)} 1`).join(' ')}`;
    expect(read(owe(20)).status).toBe('ready');
    expect(read(owe(21)).problems).toMatchObject([
      { code: 'too-many', text: 'owe:p20' },
    ]);
  });
});

describe('very long lines', () => {
  it.each([
    ['one word', `-5 ${'x'.repeat(5000)}`],
    ['many words', `-5 ${'word '.repeat(1000)}`],
    ['many numbers', `-5 food ${'7 '.repeat(2500)}`],
    ['many accounts', `-5 food ${'@card '.repeat(900)}`],
    ['many arrows', `=5 ${'main>'.repeat(1000)}`],
    ['one number', `-${'9'.repeat(5000)} food`],
    ['direction marks', '\u200f'.repeat(5000)],
  ])('reads %s with at most 20 problems', (_name, line) => {
    expect(read(line).problems.length).toBeLessThanOrEqual(20);
  });
});
