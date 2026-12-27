import { describe, expect, it } from 'vitest';
import { domainOf, plotLine, toPercent, toPlot } from './chart-model.ts';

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
});
