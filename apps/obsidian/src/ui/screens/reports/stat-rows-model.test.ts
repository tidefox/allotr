import { describe, expect, it } from 'vitest';
import { statRows, statWidth } from './stat-rows-model.ts';

describe('statRows', () => {
  it('keeps one row when everything fits', () => {
    expect(statRows(5, 6)).toEqual([5]);
  });

  it('balances the rows, the shorter first', () => {
    expect(statRows(5, 4)).toEqual([2, 3]);
    expect(statRows(5, 2)).toEqual([1, 2, 2]);
    expect(statRows(6, 2)).toEqual([2, 2, 2]);
    expect(statRows(4, 3)).toEqual([2, 2]);
  });

  it('never leaves one over when rows can hold more', () => {
    for (let count = 2; count <= 8; count += 1)
      for (let perRow = 3; perRow <= 8; perRow += 1)
        expect(statRows(count, perRow)).not.toContain(1);
  });

  it('takes one to a row when not even one fits, and none for none', () => {
    expect(statRows(3, 0)).toEqual([1, 1, 1]);
    expect(statRows(0, 4)).toEqual([]);
  });
});

describe('statWidth', () => {
  it('measures the longest line, a big figure wider', () => {
    expect(statWidth('income', '$3,231.20', undefined)).toBe(18);
    expect(statWidth('saved', '19%', '$626.20 to savings')).toBe(22);
    expect(statWidth('saved', '19%', '$626.20 to savings', true)).toBe(21);
  });
});
