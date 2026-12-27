import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { dragTo, overflows, thumbCubes } from './overlay-scrollbar-math.ts';

describe('overlay scrollbar maths', () => {
  it('needs no thumb when the content fits', () => {
    expect(overflows(400, 400)).toBe(false);
    expect(thumbCubes(400, 300, 0, 8)).toEqual({ offset: 0, size: 50 });
  });

  it('sizes the thumb by the visible share, with a floor', () => {
    expect(thumbCubes(400, 800, 0, 8).size).toBe(25);
    expect(thumbCubes(400, 400_000, 0, 8).size).toBe(3);
  });

  it('puts the thumb at the ends for the ends of the scroll range', () => {
    expect(thumbCubes(400, 800, 0, 8).offset).toBe(0);
    expect(thumbCubes(400, 800, 400, 8).offset).toBe(25);
    expect(thumbCubes(400, 800, 9999, 8).offset).toBe(25);
  });

  it('moves in whole cubes, inside the track, for any pane', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 3000 }),
        fc.integer({ min: 0, max: 100_000 }),
        fc.double({ min: 0, max: 1, noNaN: true }),
        fc.constantFrom(7, 8, 9),
        (viewport, content, at, cube) => {
          const top = at * Math.max(0, content - viewport);
          const { offset, size } = thumbCubes(viewport, content, top, cube);
          expect(Number.isInteger(offset) && Number.isInteger(size)).toBe(true);
          expect(offset).toBeGreaterThanOrEqual(0);
          expect((offset + size) * cube).toBeLessThanOrEqual(viewport);
        },
      ),
    );
  });

  it('drags the content the whole way over the free track', () => {
    const thumb = thumbCubes(400, 800, 0, 8);
    expect(dragTo(400, 800, thumb, 8, 0, 100)).toBe(200);
    expect(dragTo(400, 800, thumb, 8, 0, 200)).toBe(400);
    expect(dragTo(400, 800, thumb, 8, 0, 999)).toBe(400);
    expect(dragTo(400, 800, thumb, 8, 200, -999)).toBe(0);
    expect(dragTo(400, 300, thumb, 8, 0, 50)).toBe(0);
  });
});
