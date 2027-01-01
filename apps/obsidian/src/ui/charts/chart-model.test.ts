import { corners } from './chart-model.ts';
import { describe, expect, it } from 'vitest';
import {
  domainOf,
  plotLine,
  readingsOf,
  toPercent,
  toPlot,
} from './chart-model.ts';

describe('chart model', () => {
  it('widens the domain to include extra values', () => {
    expect(domainOf([2, 5], [0])).toEqual([0, 5]);
    expect(domainOf([])).toEqual([0, 1]);
  });

  it('flips y so larger values sit higher', () => {
    expect(toPercent(0, [0, 10], 'y')).toBe(100);
    expect(toPercent(10, [0, 10], 'y')).toBe(0);
    expect(toPercent(5, [0, 10], 'x')).toBe(50);
  });

  it('maps a point into plot space', () => {
    expect(toPlot({ x: 1, y: 5 }, [0, 2], [0, 10])).toEqual({ x: 50, y: 50 });
  });

  it('draws a line in plot space, and nothing for one point', () => {
    const line = plotLine(
      [
        { x: 0, y: 0 },
        { x: 2, y: 10 },
      ],
      [0, 2],
      [0, 10],
    );
    expect(line).toMatch(/^M0 100C.* 100 0$/);
    expect(plotLine([{ x: 1, y: 1 }], [0, 2], [0, 2])).toBe('');
  });

  it('reads every series at an x together, from left to right', () => {
    const readings = readingsOf(
      [
        {
          points: [
            { x: 1, y: 5 },
            { x: 0, y: 2 },
          ],
          hoverLabels: ['Food $5', 'Food $2'],
        },
        { points: [{ x: 1, y: 3 }], hoverLabels: ['Fun $3'] },
        { points: [{ x: 2, y: 9 }] },
      ],
      (x) => ['aug', 'sep'][x],
    );
    expect(readings.map((r) => [r.x, r.text, r.marks.length])).toEqual([
      [0, 'aug · Food $2', 1],
      [1, 'sep · Food $5 · Fun $3', 2],
    ]);
  });

  it('reads nothing without labels, and needs no title', () => {
    expect(readingsOf([{ points: [{ x: 0, y: 1 }] }])).toEqual([]);
    expect(
      readingsOf([{ points: [{ x: 0, y: 1 }], hoverLabels: ['$1'] }])[0]?.text,
    ).toBe('$1');
  });
});

describe('corners', () => {
  const line = (...ys: number[]) => corners(ys.map((y, x) => ({ x, y })));

  it('draws an even line in one piece, rounding aside', () => {
    expect(line(10, 20, 31, 41, 51)).toEqual([
      [
        { x: 0, y: 10 },
        { x: 4, y: 51 },
      ],
    ]);
  });

  it('turns where the slope changes', () => {
    expect(line(100, 200, 250, 300).map(([, to]) => to.x)).toEqual([1, 3]);
  });

  it('has nothing to draw for a point or none', () => {
    expect(line(5)).toEqual([]);
    expect(line()).toEqual([]);
  });
});
