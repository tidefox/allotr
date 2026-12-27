import { extent, linePath, linearScale, type Point } from './math.ts';

// Geometry for Chart and Sparkline: values from the server become
// percentages of the plot. Only positions are computed here, never money.

export type Domain = readonly [number, number];

/** The smallest domain over the values, widened to include `include`. */
export function domainOf(
  values: readonly number[],
  include: readonly number[] = [],
): Domain {
  return extent([...values, ...include]) ?? [0, 1];
}

/** A value as a percentage of the plot width/height (y grows upward). */
export function toPercent(
  value: number,
  domain: Domain,
  axis: 'x' | 'y',
): number {
  const scale = linearScale(domain, axis === 'x' ? [0, 100] : [100, 0]);
  return scale(value);
}

/** The point in the 0–100 plot space; y is flipped so larger is higher. */
export function toPlot(point: Point, x: Domain, y: Domain): Point {
  return { x: toPercent(point.x, x, 'x'), y: toPercent(point.y, y, 'y') };
}

/** The smoothed line through the points, as path data in plot space. */
export function plotLine(
  points: readonly Point[],
  x: Domain,
  y: Domain,
): string {
  return linePath(points.map((p) => toPlot(p, x, y)));
}

/** A range around a line at one x, in the caller's units. */
export type BandPoint = Readonly<{ x: number; low: number; high: number }>;
