import { describe, expect, it } from 'vitest';
import { gridTarget } from './grid-keys.ts';

// Three columns, seven cells.
const boxes = Array.from({ length: 7 }, (_, i) => ({
  left: (i % 3) * 100,
  top: Math.floor(i / 3) * 24,
}));

describe('gridTarget', () => {
  it.each([
    [0, 'ArrowRight', 1],
    [2, 'ArrowRight', 3],
    [6, 'ArrowRight', null],
    [0, 'ArrowLeft', null],
    [1, 'ArrowDown', 4],
    [5, 'ArrowDown', 6],
    [6, 'ArrowDown', null],
    [6, 'ArrowUp', 3],
    [4, 'Home', 0],
    [4, 'End', 6],
    [4, 'a', null],
  ])('from %i with %s to %s', (from, key, to) => {
    expect(gridTarget(boxes, from, key)).toBe(to);
  });

  it('has nowhere to go in an empty grid', () => {
    expect(gridTarget([], -1, 'Home')).toBeNull();
  });
});
