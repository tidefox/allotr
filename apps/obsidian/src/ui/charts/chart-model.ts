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

/** One place along x that can be read. */
export type Reading = Readonly<{
  x: number;
  /** What reading it says: the place, then every series that has a value. */
  text: string;
  /** The values there, one per series that has one. */
  marks: readonly Point[];
}>;

/**
 * Every place a chart can be read, from left to right. Series that share an x
 * are read together, in the order given; `title` names the place, so their
 * labels need not repeat it.
 */
export function readingsOf(
  series: readonly Readonly<{
    points: readonly Point[];
    hoverLabels?: readonly string[];
  }>[],
  title?: (x: number) => string | undefined,
): Reading[] {
  const places = new Map<number, { texts: string[]; marks: Point[] }>();
  for (const s of series) {
    const seen = new Set<number>();
    s.points.forEach((point, index) => {
      const text = s.hoverLabels?.[index];
      if (text === undefined || seen.has(point.x)) return;
      seen.add(point.x);
      const place = places.get(point.x) ?? { texts: [], marks: [] };
      places.set(point.x, place);
      place.texts.push(text);
      place.marks.push(point);
    });
  }
  return [...places]
    .sort(([a], [b]) => a - b)
    .map(([x, { texts, marks }]) => {
      const name = title?.(x);
      return {
        x,
        marks,
        text: (name === undefined ? texts : [name, ...texts]).join(' · '),
      };
    });
}

/**
 * The straight stretches of a line through `points`, in order: a dashed line
 * drawn point by point would start its dashes again at every one. A point a
 * unit off its stretch is rounding, not a corner.
 */
export function corners(points: readonly Point[]): [Point, Point][] {
  const parts: [Point, Point][] = [];
  let from = points[0];
  if (from === undefined) return parts;
  for (let at = 1; at < points.length; at += 1) {
    const here = points[at];
    const next = points[at + 1];
    if (here === undefined) break;
    if (next !== undefined) {
      const slope = (here.y - from.y) / (here.x - from.x);
      const step = (next.y - here.y) / (next.x - here.x);
      if (Math.abs(step - slope) <= 2) continue;
    }
    parts.push([from, here]);
    from = here;
  }
  return parts;
}
