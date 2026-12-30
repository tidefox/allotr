import { describe, expect, it } from 'vitest';
import {
  editDistance,
  findByWord,
  findClosest,
  findExact,
  findPartial,
  indexNames,
} from './names.ts';

const index = indexNames(
  [
    'Food',
    'Fun',
    'Eating out',
    'Usd-Card',
    'usd card',
    'Café ☕',
    'Rent 2',
  ].map((name) => ({ id: name, name })),
);
const names = (items: readonly { name: string }[] | undefined) =>
  items?.map(({ name }) => name) ?? [];

describe('findExact', () => {
  it.each([
    ['food', ['Food']],
    ['FOOD', ['Food']],
    ['eating   out', ['Eating out']],
    ['eating-out', ['Eating out']],
    ['cafe\u0301 ☕\ufe0f', ['Café ☕']],
    ['\u200ffood', ['Food']],
    ['foo', []],
    ['', []],
    ['-', []],
  ])('finds %j', (text, expected) => {
    expect(names(findExact(index, text))).toEqual(expected);
  });

  it('prefers the spelling with the same hyphens', () => {
    expect(names(findExact(index, 'usd-card'))).toEqual(['Usd-Card']);
    expect(names(findExact(index, 'usd card'))).toEqual(['usd card']);
    expect(names(findExact(index, 'usd_card'))).toHaveLength(2);
  });
});

describe('findPartial', () => {
  it('finds a unique beginning, a last word, and every candidate', () => {
    expect(findPartial(index, 'ea')).toMatchObject({ match: 'prefix' });
    expect(findPartial(index, 'out')).toMatchObject({ match: 'last-word' });
    expect(names(findPartial(index, 'f')?.items)).toEqual(['Food', 'Fun']);
    expect(findPartial(index, 'ut')).toBeNull();
    expect(findPartial(index, '-')).toBeNull();
  });

  it('counts a beginning and a last word alike', () => {
    const two = indexNames(
      ['Card games', 'Credit card'].map((name) => ({ id: name, name })),
    );
    expect(findPartial(two, 'card')?.items).toHaveLength(2);
  });
});

describe('findByWord', () => {
  it('wants a whole first or last word', () => {
    expect(names(findByWord(index, 'eating'))).toEqual(['Eating out']);
    expect(findByWord(index, 'eat')).toEqual([]);
  });
});

describe('findClosest', () => {
  it.each([
    ['fod', ['Food']],
    ['ofod', ['Food']],
    ['eatign', ['Eating out']],
    ['lunch', []],
    ['x', []],
    ['x'.repeat(5000), []],
  ])('finds what %j may be a slip for', (text, expected) => {
    expect(names(findClosest(index, text))).toEqual(expected);
  });
});

describe('editDistance', () => {
  it('counts inserts, deletes, replacements and swaps up to a limit', () => {
    expect(editDistance('food', 'food', 2)).toBe(0);
    expect(editDistance('fod', 'food', 2)).toBe(1);
    expect(editDistance('fodo', 'food', 2)).toBe(1);
    expect(editDistance('rent', 'food', 2)).toBeNull();
    expect(editDistance('', 'ab', 2)).toBe(2);
  });
});
