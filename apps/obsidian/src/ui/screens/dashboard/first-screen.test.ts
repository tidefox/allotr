import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { CYCLE_ROWS, firstScreen } from './first-screen.ts';

const cube = 8;
const least = CYCLE_ROWS * cube + 4;

describe('firstScreen', () => {
  it('leaves the third row its room when all three fit', () => {
    expect(firstScreen({ pane: 900, second: 280, third: 150, cube })).toBe(746);
  });

  it('fills the pane when they do not', () => {
    expect(firstScreen({ pane: 670, second: 280, third: 150, cube })).toBe(670);
  });

  it('keeps the least height in a low pane', () => {
    expect(firstScreen({ pane: 400, second: 280, third: 150, cube })).toBe(
      least + 280,
    );
  });

  it('scrolls by the third row or more, or not at all', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 200, max: 2000 }),
        fc.integer({ min: 100, max: 1200 }),
        fc.integer({ min: 100, max: 400 }),
        (pane, second, third) => {
          const height = firstScreen({ pane, second, third, cube });
          expect(height).toBeGreaterThanOrEqual(least + second);
          const scroll = height + 4 + third - pane;
          expect(scroll <= 0 || scroll >= third).toBe(true);
        },
      ),
    );
  });
});
