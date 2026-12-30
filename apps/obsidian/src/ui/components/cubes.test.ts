import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  clampFraction,
  cubeShares,
  figureSize,
  isNearLimit,
  partAt,
  percent,
} from './cubes.ts';

describe('clampFraction', () => {
  it.each([
    [Number.NaN, 0],
    [-0.5, 0],
    [0, 0],
    [0.25, 0.25],
    [1, 1],
    [3, 1],
    [Infinity, 1],
    [-Infinity, 0],
  ])('%s → %s', (input, expected) => {
    expect(clampFraction(input)).toBe(expected);
  });
});

describe('percent', () => {
  it('writes a width with two decimals', () => {
    expect(percent(0.5)).toBe('50%');
    expect(percent(1 / 3)).toBe('33.33%');
    expect(percent(2)).toBe('100%');
  });
});

describe('isNearLimit', () => {
  it.each([
    [0, false],
    [0.5, false],
    [0.89, false],
    [0.9, true],
    [0.97, true],
    [1, true],
    [2, true],
    [Number.NaN, false],
  ])('%s → %s', (input, expected) => {
    expect(isNearLimit(input)).toBe(expected);
  });
});

describe('cubeShares', () => {
  it('splits whole cubes by the largest remainder', () => {
    expect(cubeShares([0.5, 0.25, 0.25], 8)).toEqual([4, 2, 2]);
    expect(cubeShares([1, 1, 1], 10)).toEqual([4, 3, 3]);
  });

  it('keeps a cube for a small part, and none for an empty one', () => {
    expect(cubeShares([0.999, 0.001, 0], 10)).toEqual([9, 1, 0]);
    expect(cubeShares([0, 0], 10)).toEqual([0, 0]);
    expect(cubeShares([-1, 0.2], 4)).toEqual([0, 4]);
  });

  it('fills every cube, whatever the parts', async () => {
    await fc.assert(
      fc.property(
        fc.array(fc.double(), { minLength: 1, maxLength: 12 }),
        fc.integer({ min: 0, max: 400 }),
        (parts, total) => {
          const cubes = cubeShares(parts, total);
          const drawn = parts.filter((p) => Number.isFinite(p) && p > 0);
          expect(cubes).toHaveLength(parts.length);
          expect(cubes.every((n) => Number.isInteger(n) && n >= 0)).toBe(true);
          expect(cubes.reduce((a, b) => a + b, 0)).toBe(
            drawn.length === 0 ? 0 : total,
          );
          if (total >= drawn.length)
            expect(cubes.filter((n) => n > 0)).toHaveLength(drawn.length);
        },
      ),
    );
  });
});

describe('partAt', () => {
  it('finds the part under a cube', () => {
    expect([0, 1, 2, 3, 4, -1].map((at) => partAt([2, 0, 2], at))).toEqual([
      0, 0, 2, 2, -1, -1,
    ]);
  });
});

describe('figureSize', () => {
  it('steps down until the figure fits', () => {
    expect(figureSize('$1,136.25'.length, 18)).toBe('text-figure');
    expect(figureSize('$1,234,567.89'.length, 20)).toBe('text-big');
    expect(figureSize('$1,234,567.89'.length, 18)).toBe('text-base');
  });
});
