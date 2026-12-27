import { describe, expect, it } from 'vitest';
import { readingAfter } from './use-reading.ts';

describe('readingAfter', () => {
  it('starts where the chart says and then moves by one', () => {
    expect(readingAfter('ArrowRight', null, 30, 20)).toBe(20);
    expect(readingAfter('ArrowRight', 20, 30, 20)).toBe(21);
    expect(readingAfter('ArrowLeft', 20, 30, 20)).toBe(19);
  });

  it('stops at the ends', () => {
    expect(readingAfter('ArrowLeft', 0, 30, 20)).toBe(0);
    expect(readingAfter('ArrowRight', 29, 30, 20)).toBe(29);
    expect(readingAfter('Home', 9, 30, 20)).toBe(0);
    expect(readingAfter('End', 9, 30, 20)).toBe(29);
  });

  it('leaves other keys, and a chart without values, alone', () => {
    expect(readingAfter('a', 3, 30, 20)).toBeNull();
    expect(readingAfter('ArrowLeft', null, 0, -1)).toBeNull();
  });
});
