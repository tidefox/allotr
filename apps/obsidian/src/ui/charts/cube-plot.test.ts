import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  apart,
  areaCubes,
  bandCubes,
  clearSpot,
  columnOf,
  columnSlots,
  cubesFor,
  cubeWorth,
  dayLabels,
  daySlots,
  fillBlocks,
  grownDays,
  fitLabels,
  LABEL_ROWS,
  labelsThatFit,
  rowOf,
  spreadLabels,
  valueAt,
  type Block,
} from './cube-plot.ts';

const area = (blocks: readonly Block[]) =>
  blocks.reduce((sum, [, , width, height]) => sum + width * height, 0);

describe('cubeWorth', () => {
  it('is a round number of minor units', () => {
    expect(cubeWorth(5600, 60)).toBe(100);
    expect(cubeWorth(12_045, 60)).toBe(250);
    expect(cubeWorth(100, 100)).toBe(1);
    // 2.5 minor units do not exist.
    expect(cubeWorth(250, 100)).toBe(5);
  });

  it('is 0 with nothing to measure', () => {
    expect(cubeWorth(0, 40)).toBe(0);
    expect(cubeWorth(-20, 40)).toBe(0);
    expect(cubeWorth(20, 0)).toBe(0);
    expect(cubeWorth(Infinity, 10)).toBe(0);
  });

  it('fits any amount without wasting more than 60 % of the plot', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 1, max: Number.MAX_SAFE_INTEGER }),
        fc.integer({ min: 1, max: 400 }),
        (max, cubes) => {
          const worth = cubeWorth(max, cubes);
          expect(Number.isInteger(worth)).toBe(true);
          expect(max / worth).toBeLessThanOrEqual(cubes);
          if (worth > 1) expect((max / worth) * 2.5).toBeGreaterThan(cubes);
        },
      ),
    );
  });
});

describe('cubesFor', () => {
  it('shows anything above zero, and never more than there is', () => {
    expect(cubesFor(1, 100, 30)).toBe(1);
    expect(cubesFor(0, 100, 30)).toBe(0);
    expect(cubesFor(-500, 100, 30)).toBe(0);
    expect(cubesFor(249, 100, 30)).toBe(2);
    expect(cubesFor(9900, 100, 30)).toBe(30);
    expect(cubesFor(5, 0, 30)).toBe(0);
  });
});

describe('fillBlocks', () => {
  it('fills left to right and then up', () => {
    expect(fillBlocks(4, 3, 0, 7)).toEqual([
      [4, 0, 3, 2],
      [4, 2, 1, 1],
    ]);
    expect(fillBlocks(4, 3, 7, 9)).toEqual([[5, 2, 2, 1]]);
    expect(fillBlocks(0, 2, 3, 3)).toEqual([]);
  });

  it('covers every cube once', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 12 }),
        fc.integer({ min: 0, max: 200 }),
        fc.integer({ min: 0, max: 200 }),
        (width, from, more) => {
          const blocks = fillBlocks(0, width, from, from + more);
          expect(area(blocks)).toBe(more);
          for (const [column, , wide] of blocks)
            expect(column + wide).toBeLessThanOrEqual(width);
        },
      ),
    );
  });
});

describe('daySlots', () => {
  it('gives a day as many cubes as there is room for, one between', () => {
    expect(daySlots(30, 97)).toEqual({ start: 0, count: 30, slot: 3, wide: 2 });
    expect(daySlots(30, 45)).toEqual({ start: 0, count: 30, slot: 1, wide: 1 });
  });

  it('draws a run with today when the days do not fit', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 400 }),
        fc.integer({ min: 0, max: 160 }),
        fc.nat(),
        (days, width, pick) => {
          const today = pick % days;
          const { start, count, slot, wide } = daySlots(days, width, today);
          expect(start).toBeGreaterThanOrEqual(0);
          expect(start + count).toBeLessThanOrEqual(days);
          expect(count * slot).toBeLessThanOrEqual(Math.max(width, 0));
          expect(wide).toBeGreaterThanOrEqual(1);
          if (count === 0) return;
          expect(today).toBeGreaterThanOrEqual(start);
          expect(today).toBeLessThan(start + count);
        },
      ),
    );
  });
});

describe('dayLabels', () => {
  const numbers = [25, 26, 27, 28, 29, 30, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

  it('names every day from three cubes a day', () => {
    expect(dayLabels(numbers, 3, 4).every(Boolean)).toBe(true);
  });

  it('names the first, every fifth and today, with air between', () => {
    const named = numbers.filter((_, i) => dayLabels(numbers, 1, 14)[i]);
    expect(named).toEqual([25, 30, 5, 9]);
  });
});

describe('columnSlots', () => {
  it('stays inside the plot and keeps columns apart when it can', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 60 }),
        fc.integer({ min: 0, max: 200 }),
        (data, width) => {
          const { count, slot, wide } = columnSlots(data, width);
          expect(count * slot).toBeLessThanOrEqual(Math.max(width, 0));
          expect(wide).toBeGreaterThanOrEqual(1);
          expect(wide).toBeLessThanOrEqual(Math.max(1, slot - 1));
        },
      ),
    );
  });
});

describe('labelsThatFit', () => {
  it('centres each label and drops what would touch', () => {
    expect(labelsThatFit([3, 3, 3], 6, 18)).toEqual([1.5, 7.5, 13.5]);
    expect(labelsThatFit([3, 3, 3], 3, 9)).toEqual([0, null, 6]);
    expect(labelsThatFit([3, 0, 3], 6, 18)).toEqual([1.5, null, 13.5]);
  });

  it('keeps the highest rank first', () => {
    expect(labelsThatFit([3, 3], 3, 6, [1, 9])).toEqual([null, 3]);
  });
});

describe('apart', () => {
  it('drops the later one in order when two touch', () => {
    expect([...apart([0, 6, 12], [6, 6, 6], 20, [0, 2, 1])]).toEqual([0, 2]);
    expect([...apart([0, 7, 14], [6, 6, 6], 20, [0, 2, 1])]).toEqual([0, 2, 1]);
    expect([...apart([0, 7], [6, 6], 20, [1, 0])]).toEqual([1, 0]);
  });
});

describe('valueAt', () => {
  const points = [
    { x: 2, y: 10 },
    { x: 4, y: 30 },
  ];

  it('lies on the straight line, and nowhere outside it', () => {
    expect(valueAt(points, 2)).toBe(10);
    expect(valueAt(points, 3)).toBe(20);
    expect(valueAt(points, 4)).toBe(30);
    expect(valueAt(points, 1)).toBeUndefined();
    expect(valueAt(points, 5)).toBeUndefined();
    expect(valueAt([], 1)).toBeUndefined();
  });
});

describe('rowOf and columnOf', () => {
  it('put the ends in the outer cubes and a flat domain in the middle', () => {
    expect(rowOf(0, [0, 100], 10)).toBe(0);
    expect(rowOf(100, [0, 100], 10)).toBe(9);
    expect(rowOf(5, [5, 5], 10)).toBe(5);
    expect(columnOf(0, [0, 29], 90)).toBe(0);
    expect(columnOf(29, [0, 29], 90)).toBe(89);
  });
});

describe('areaCubes', () => {
  it('has one column of cubes per cube of width, down to the base', () => {
    const { edge, body } = areaCubes(
      [
        { x: 0, y: 0 },
        { x: 3, y: 30 },
      ],
      [0, 3],
      [0, 40],
      4,
      4,
    );
    expect(edge).toEqual([
      [0, 0, 1, 1],
      [1, 1, 1, 1],
      [2, 2, 1, 1],
      [3, 3, 1, 1],
    ]);
    expect(area(body)).toBe(0 + 1 + 2 + 3);
  });

  it('joins a jump, so the line has no hole', () => {
    const { edge } = areaCubes(
      [
        { x: 0, y: 0 },
        { x: 1, y: 100 },
      ],
      [0, 1],
      [0, 100],
      2,
      10,
    );
    expect(edge).toEqual([
      [0, 0, 1, 1],
      [1, 1, 1, 9],
    ]);
  });

  it('hangs a debt from the top, where zero is nearest', () => {
    const { edge, body } = areaCubes(
      [
        { x: 0, y: -100 },
        { x: 1, y: -100 },
      ],
      [0, 1],
      [-100, 0],
      2,
      5,
    );
    expect(edge.map(([, row]) => row)).toEqual([0, 0]);
    expect(body).toEqual([
      [0, 1, 1, 4],
      [1, 1, 1, 4],
    ]);
  });

  it('marks one point, and nothing without any', () => {
    const one = areaCubes([{ x: 1, y: 5 }], [0, 2], [0, 10], 3, 4);
    expect(one.edge).toHaveLength(1);
    expect(areaCubes([], [0, 1], [0, 1], 3, 4).edge).toEqual([]);
  });

  it('stays inside the plot for any data', async () => {
    await fc.assert(
      fc.property(
        fc.array(
          fc.record({
            x: fc.integer({ min: 0, max: 60 }),
            y: fc.integer({ min: -(10 ** 12), max: 10 ** 12 }),
          }),
          { minLength: 1, maxLength: 30 },
        ),
        fc.integer({ min: 0, max: 120 }),
        fc.integer({ min: 0, max: 40 }),
        (points, columns, rows) => {
          const xs = points.map((p) => p.x);
          const ys = points.map((p) => p.y);
          const { edge, body } = areaCubes(
            points,
            [Math.min(...xs), Math.max(...xs)],
            [Math.min(...ys), Math.max(...ys)],
            columns,
            rows,
          );
          for (const [column, row, width, height] of [...edge, ...body]) {
            expect(height).toBeGreaterThan(0);
            expect(row).toBeGreaterThanOrEqual(0);
            expect(row + height).toBeLessThanOrEqual(rows);
            expect(column + width).toBeLessThanOrEqual(columns);
          }
        },
      ),
    );
  });
});

describe('bandCubes', () => {
  const band = [
    { x: 0, low: 20, high: 40 },
    { x: 10, low: 50, high: 400 },
  ];

  it('covers low to high, held at the top of the plot', () => {
    const blocks = bandCubes(band, [0, 10], [0, 100], 2, 10);
    expect(blocks).toEqual([
      [0, 2, 1, 3],
      [1, 5, 1, 5],
    ]);
  });

  it('needs two points', () => {
    expect(bandCubes(band.slice(0, 1), [0, 10], [0, 100], 5, 10)).toEqual([]);
  });
});

describe('spreadLabels', () => {
  it('leaves labels that do not touch where they are', () => {
    expect(
      spreadLabels(
        [
          { left: 0, width: 5, bottom: 3 },
          { left: 10, width: 5, bottom: 3 },
        ],
        20,
      ),
    ).toEqual([3, 3]);
  });

  it('stacks the ones that would overlap, the top one over the plot', () => {
    expect(
      spreadLabels(
        [
          { left: 0, width: 8, bottom: 9 },
          { left: 2, width: 8, bottom: 9 },
        ],
        10,
      ),
    ).toEqual([10 - LABEL_ROWS, 10]);
  });
});

describe('clearSpot', () => {
  it('stays at the right end when nothing is behind it', () => {
    expect(clearSpot([9, 9, 1, 1, 1, 1], 2, 6, 12, 4)).toBe(6);
  });

  it('moves left off a tall day', () => {
    expect(clearSpot([1, 1, 1, 1, 9, 1], 2, 6, 12, 4)).toBe(2);
  });

  it('gives up at the right end', () => {
    expect(clearSpot([9, 9, 9, 9, 9, 9], 2, 6, 12, 4)).toBe(6);
    expect(clearSpot([], 1, 14, 0, 0)).toBe(0);
  });
});

describe('fitLabels', () => {
  const at = (left: number, length = 8, lane = 0, keep = false) => ({
    left,
    length,
    lane,
    keep,
  });

  it('uses another line before it gives up on a label', () => {
    expect(
      fitLabels([at(0), at(2)], 2, 40).map((l) => [l.index, l.lane]),
    ).toEqual([
      [0, 0],
      [1, 1],
    ]);
  });

  it('counts the labels with no room in the one before', () => {
    expect(fitLabels([at(0), at(1), at(2), at(3)], 1, 40)).toEqual([
      { index: 0, lane: 0, left: 0, more: 3 },
    ]);
  });

  it('places a kept label first', () => {
    const fitted = fitLabels([at(30), at(32, 8, 0, true)], 1, 40);
    expect(fitted).toEqual([{ index: 1, lane: 0, left: 32, more: 0 }]);
  });

  it('never lets two labels touch or leave the line', async () => {
    await fc.assert(
      fc.property(
        fc.array(
          fc.record({
            left: fc.integer({ min: -10, max: 80 }),
            length: fc.integer({ min: 1, max: 24 }),
            lane: fc.integer({ min: 0, max: 3 }),
          }),
          { maxLength: 30 },
        ),
        fc.integer({ min: 0, max: 90 }),
        (labels, width) => {
          const fitted = fitLabels(labels, 4, width);
          const spans = fitted.map(({ index, lane, left, more }) => ({
            lane,
            left,
            end:
              left +
              (labels[index]?.length ?? 0) +
              (more === 0 ? 0 : 2 + String(more).length),
          }));
          spans.forEach((a, i) => {
            expect(a.left).toBeGreaterThanOrEqual(0);
            expect(a.end).toBeLessThanOrEqual(width);
            for (const b of spans.slice(i + 1))
              if (a.lane === b.lane)
                expect(a.end < b.left || b.end < a.left).toBe(true);
          });
        },
      ),
    );
  });
});

describe('grownDays', () => {
  const days = (...values: (number | null)[]) =>
    values.map((value, i) => ({ id: `d${String(i)}`, value }));

  it('has only the day an entry added to, with its value before', () => {
    expect([...grownDays(days(5, 0, null), days(5, 120, null))]).toEqual([
      ['d1', 0],
    ]);
  });

  it('has nothing for an undo, or a day that has only begun', () => {
    expect(grownDays(days(5, 120, null), days(5, 0, 0)).size).toBe(0);
  });

  it('has nothing for another period', () => {
    const other = days(50, 50).map((day) => ({ ...day, id: `x${day.id}` }));
    expect(grownDays(days(5, 5), other).size).toBe(0);
    expect(grownDays(days(5, 5), days(50)).size).toBe(0);
  });
});
