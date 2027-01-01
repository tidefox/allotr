import type { Point } from './math.ts';

// Which cubes a chart lights (docs/ui.md §4 "Charts"). Everything here is in
// whole cubes: columns count from the left, rows from the bottom. It sizes
// marks from server figures and never makes an amount.

/** A block of cubes: column, row (from the bottom), and how many each way. */
export type Block = readonly [
  column: number,
  row: number,
  width: number,
  height: number,
];

const STEPS = [1, 2, 2.5, 5] as const;

/**
 * What one cube is worth, in whole minor units, so that `max` fits in
 * `cubes`: the smallest of 1, 2, 2.5 or 5 times a power of ten. 0 when there
 * is nothing to measure.
 */
export function cubeWorth(max: number, cubes: number): number {
  if (!Number.isFinite(max) || max <= 0 || cubes < 1) return 0;
  for (let power = 1; ; power *= 10)
    for (const step of STEPS) {
      const worth = step * power;
      if (Number.isInteger(worth) && max / worth <= cubes) return worth;
    }
}

/** The cubes a value lights: to the nearest, at least one above zero. */
export function cubesFor(value: number, worth: number, most: number): number {
  if (worth <= 0 || value <= 0) return 0;
  return Math.min(most, Math.max(1, Math.round(value / worth)));
}

/**
 * Cubes `from` up to `to` of a column `width` wide, which fills left to right
 * and then up, as blocks.
 */
export function fillBlocks(
  column: number,
  width: number,
  from: number,
  to: number,
): Block[] {
  const blocks: Block[] = [];
  let at = from;
  while (at < to) {
    const row = Math.floor(at / width);
    const left = at - row * width;
    const fullRows = left === 0 ? Math.floor((to - at) / width) : 0;
    if (fullRows > 0) {
      blocks.push([column, row, width, fullRows]);
      at += fullRows * width;
    } else {
      const count = Math.min(width - left, to - at);
      blocks.push([column + left, row, count, 1]);
      at += count;
    }
  }
  return blocks;
}

/**
 * The days whose value went up, with the value before. Nothing when the days
 * are not the same ones: that is another period, not an entry.
 */
export function grownDays(
  before: readonly Readonly<{ id: string; value: number | null }>[],
  after: readonly Readonly<{ id: string; value: number | null }>[],
): ReadonlyMap<string, number> {
  const grown = new Map<string, number>();
  if (before.length !== after.length) return grown;
  for (const [index, day] of after.entries()) {
    const old = before[index];
    if (old?.id !== day.id) return new Map();
    if (old.value !== null && day.value !== null && day.value > old.value)
      grown.set(day.id, old.value);
  }
  return grown;
}

export type DaySlots = Readonly<{
  /** The first day drawn; later than 0 when they do not all fit. */
  start: number;
  /** Days drawn. */
  count: number;
  /** Cubes from one day to the next, its gap included. */
  slot: number;
  /** Lit cubes across. */
  wide: number;
}>;

/**
 * Equal columns for `days` in `width` cubes, a cube apart once there is room.
 * With more days than cubes, a run that has `today` in it is drawn.
 */
export function daySlots(days: number, width: number, today = -1): DaySlots {
  const count = Math.max(0, Math.min(days, width));
  const slot = count === 0 ? 1 : Math.max(1, Math.floor(width / count));
  const wanted = today < 0 ? 0 : today - Math.floor(count * 0.7);
  return {
    start: Math.min(days - count, Math.max(0, wanted)),
    count,
    slot,
    wide: Math.max(1, slot - 1),
  };
}

/**
 * The places in a row of day numbers that get a label: every one from three
 * cubes a day, else those `every` picks that leave `keep` room.
 */
export function dayLabels(
  numbers: readonly number[],
  slot: number,
  keep: number,
): boolean[] {
  if (slot >= 3) return numbers.map(() => true);
  // A label is two characters and needs a cube of air on each side.
  const apart = Math.ceil(4 / slot);
  let last = -Infinity;
  return numbers.map((number, index) => {
    if (index === keep) return true;
    const first = index === 0;
    if (!first && number % 5 !== 0) return false;
    if (keep >= 0 && Math.abs(index - keep) < apart) return false;
    if (index - last < apart) return false;
    last = index;
    return true;
  });
}

/** The value on the straight line between the points around `x`. */
export function valueAt(
  points: readonly Point[],
  x: number,
): number | undefined {
  const first = points[0];
  const last = points.at(-1);
  if (first === undefined || last === undefined) return undefined;
  // Rounding must not lose the ends.
  const slack = Math.abs(last.x - first.x) * 1e-9;
  if (x < first.x - slack || x > last.x + slack) return undefined;
  for (let i = 1; i < points.length; i += 1) {
    const from = points[i - 1];
    const to = points[i];
    if (from === undefined || to === undefined || x > to.x) continue;
    const span = to.x - from.x;
    if (span <= 0) return to.y;
    return from.y + ((x - from.x) / span) * (to.y - from.y);
  }
  return last.y;
}

export type Range = readonly [number, number];

/** The row a value sits in; a flat domain has it halfway up. */
export function rowOf(value: number, domain: Range, rows: number): number {
  const [low, high] = domain;
  const share = high === low ? 0.5 : (value - low) / (high - low);
  return Math.min(rows - 1, Math.max(0, Math.floor(share * rows)));
}

/** The column an x sits in: the first and last x are the outer columns. */
export function columnOf(x: number, domain: Range, columns: number): number {
  const [low, high] = domain;
  const share = high === low ? 0.5 : (x - low) / (high - low);
  return Math.min(columns - 1, Math.max(0, Math.round(share * (columns - 1))));
}

export type AreaCubes = Readonly<{
  /** The cube of the value itself, joined up where the line jumps. */
  edge: Block[];
  /** The cubes between it and the base line. */
  body: Block[];
}>;

/**
 * A line and the area under it, one column of cubes after the other. The area
 * hangs from the zero line, or from the side of the plot nearest to zero.
 */
export function areaCubes(
  points: readonly Point[],
  x: Range,
  y: Range,
  columns: number,
  rows: number,
): AreaCubes {
  const edge: Block[] = [];
  const body: Block[] = [];
  if (columns < 1 || rows < 1) return { edge, body };
  const sorted = [...points].sort((a, b) => a.x - b.x);
  const [low, high] = y;
  const hangs = high <= 0 && low < 0;
  // The first row over the base line, and the first one under it.
  const base = low < 0 && high > 0 ? rowOf(0, y, rows) : hangs ? rows : 0;
  // One point still marks its column.
  const only = sorted.length === 1 ? sorted[0] : undefined;
  let before: number | undefined;
  for (let column = 0; column < columns; column += 1) {
    const at =
      columns === 1 ? x[1] : x[0] + (column / (columns - 1)) * (x[1] - x[0]);
    const value =
      only === undefined
        ? valueAt(sorted, at)
        : columnOf(only.x, x, columns) === column
          ? only.y
          : undefined;
    if (value === undefined) {
      before = undefined;
      continue;
    }
    const row = rowOf(value, y, rows);
    // Rising or falling by more than a cube: fill the step, so the line holds.
    const from =
      before === undefined || Math.abs(row - before) <= 1
        ? row
        : row > before
          ? before + 1
          : before - 1;
    const bottom = Math.min(row, from);
    const top = Math.max(row, from);
    edge.push([column, bottom, 1, top - bottom + 1]);
    if (bottom > base) body.push([column, base, 1, bottom - base]);
    else if (top < base - 1) body.push([column, top + 1, 1, base - top - 1]);
    before = row;
  }
  return { edge, body };
}

/** The cubes from a low to a high line, one column after the other. */
export function bandCubes(
  band: readonly Readonly<{ x: number; low: number; high: number }>[],
  x: Range,
  y: Range,
  columns: number,
  rows: number,
): Block[] {
  if (band.length < 2 || columns < 2 || rows < 1) return [];
  const lows = band.map((b) => ({ x: b.x, y: b.low }));
  const highs = band.map((b) => ({ x: b.x, y: b.high }));
  const blocks: Block[] = [];
  for (let column = 0; column < columns; column += 1) {
    const at = x[0] + (column / (columns - 1)) * (x[1] - x[0]);
    const low = valueAt(lows, at);
    const high = valueAt(highs, at);
    if (low === undefined || high === undefined) continue;
    const bottom = rowOf(low, y, rows);
    blocks.push([column, bottom, 1, rowOf(high, y, rows) - bottom + 1]);
  }
  return blocks;
}

export type LabelBox = Readonly<{
  /** Left edge, width and bottom edge in cubes. */
  left: number;
  width: number;
  bottom: number;
}>;

/** A label is a line of type two cubes tall. */
export const LABEL_ROWS = 2;

/**
 * Lifts labels off the ones below them, then keeps the stack inside `rows`,
 * and one more label over the top. Returns each one's bottom edge, in the
 * order given.
 */
export function spreadLabels(
  boxes: readonly LabelBox[],
  rows: number,
): number[] {
  const crosses = (a: LabelBox, b: LabelBox) =>
    a.left < b.left + b.width && b.left < a.left + a.width;
  const order = boxes
    .map((box, index) => ({ box, index }))
    .sort((a, b) => a.box.bottom - b.box.bottom || a.index - b.index);
  const bottoms = boxes.map((box) => box.bottom);
  const settle = (
    list: typeof order,
    move: (bottom: number, other: number) => number,
  ) => {
    list.forEach(({ box, index }, place) => {
      for (const other of list.slice(0, place))
        if (crosses(box, other.box))
          bottoms[index] = move(bottoms[index] ?? 0, bottoms[other.index] ?? 0);
    });
  };
  settle(order, (bottom, other) => Math.max(bottom, other + LABEL_ROWS));
  bottoms.forEach((bottom, index) => {
    bottoms[index] = Math.max(0, Math.min(rows, bottom));
  });
  settle([...order].reverse(), (bottom, other) =>
    Math.min(bottom, other - LABEL_ROWS),
  );
  return bottoms;
}

/** The widest a column of `Columns` gets, in cubes. */
const WIDEST = 12;

/** Equal slots over the whole width, each with a column in its middle. */
export function columnSlots(
  data: number,
  width: number,
): Readonly<{ count: number; slot: number; wide: number }> {
  const count = Math.max(0, Math.min(data, width));
  const slot = count === 0 ? 1 : Math.max(1, Math.floor(width / count));
  const gap = slot >= 6 ? 2 : slot >= 2 ? 1 : 0;
  return { count, slot, wide: Math.min(WIDEST, slot - gap) };
}

/** The labels that keep a cube between them, taken in `order`. */
export function apart(
  starts: readonly number[],
  lengths: readonly number[],
  width: number,
  order: readonly number[],
): ReadonlySet<number> {
  const kept = new Set<number>();
  const crosses = (a: number, b: number) =>
    (starts[a] ?? 0) < (starts[b] ?? 0) + (lengths[b] ?? 0) + 1 &&
    (starts[b] ?? 0) < (starts[a] ?? 0) + (lengths[a] ?? 0) + 1;
  for (const i of order) {
    const length = lengths[i] ?? 0;
    if (length === 0 || length > width) continue;
    if (![...kept].some((other) => crosses(i, other))) kept.add(i);
  }
  return kept;
}

/**
 * Where each label centred on its slot starts, in cubes, or null for one that
 * would touch another or that is empty. `rank` says which ones matter most:
 * by default the first and then every following one there is room for.
 */
export function labelsThatFit(
  lengths: readonly number[],
  slot: number,
  width: number,
  rank?: readonly number[],
): (number | null)[] {
  const starts = lengths.map((length, i) =>
    Math.max(0, Math.min(width - length, i * slot + (slot - length) / 2)),
  );
  const order = lengths.map((_, i) => i);
  if (rank !== undefined)
    order.sort((a, b) => (rank[b] ?? 0) - (rank[a] ?? 0) || a - b);
  const kept = apart(starts, lengths, width, order);
  return starts.map((start, i) => (kept.has(i) ? start : null));
}

/**
 * Where a label `wide` cubes long starts so that no column of a day plot runs
 * behind it: the furthest right there is, and the right end when every place
 * has one. `tops` is the rows each day lights, `row` the label's lowest.
 */
export function clearSpot(
  tops: readonly number[],
  slot: number,
  wide: number,
  columns: number,
  row: number,
): number {
  const end = Math.max(0, columns - wide);
  for (let left = end; left >= 0; left -= 1) {
    const first = Math.floor(left / slot);
    const last = Math.ceil((left + wide) / slot);
    if (tops.slice(first, last).every((top) => top <= row)) return left;
  }
  return end;
}

/** A label that wants a place on one of a few lines, in cubes. */
export type LaneLabel = Readonly<{
  /** Where it would start and how long it is. */
  left: number;
  length: number;
  /** The line it tries first. */
  lane: number;
  /** Placed before the rest, so it is never grouped away. */
  keep?: boolean;
}>;

export type FittedLabel = Readonly<{
  index: number;
  lane: number;
  left: number;
  /** How many further labels this one stands for: it is drawn with `+n`. */
  more: number;
}>;

/**
 * Labels on `lanes` lines of `width` cubes, none touching another. They are
 * taken in order; one with no room is counted by the label placed before it,
 * which grows by its `+n`.
 */
export function fitLabels(
  labels: readonly LaneLabel[],
  lanes: number,
  width: number,
): FittedLabel[] {
  type Placed = {
    index: number;
    lane: number;
    left: number;
    size: number;
    more: number;
  };
  const kept: Placed[] = [];
  const grouped: Placed[] = [];
  const free = (lane: number, left: number, size: number, self?: Placed) =>
    left >= 0 &&
    left + size <= width &&
    [...kept, ...grouped].every(
      (p) =>
        p === self ||
        p.lane !== lane ||
        left > p.left + p.size ||
        p.left > left + size,
    );
  const place = (index: number, into: Placed[]): boolean => {
    const label = labels[index];
    if (label === undefined) return true;
    const size = label.length;
    const left = Math.max(0, Math.min(width - size, label.left));
    for (let turn = 0; turn < lanes; turn++) {
      const lane = (label.lane + turn) % lanes;
      if (!free(lane, left, size)) continue;
      into.push({ index, lane, left, size, more: 0 });
      return true;
    }
    return false;
  };
  labels.forEach((label, index) => {
    if (label.keep === true) place(index, kept);
  });
  labels.forEach((label, index) => {
    if (label.keep === true || place(index, grouped)) return;
    let count = 1;
    for (let host = grouped.pop(); host !== undefined; host = grouped.pop()) {
      const more = host.more + count;
      // The label, a space, `+` and the count.
      const size = (labels[host.index]?.length ?? 0) + 2 + String(more).length;
      const left = Math.min(host.left, width - size);
      if (free(host.lane, left, size)) {
        grouped.push({ ...host, left, size, more });
        return;
      }
      count = more + 1;
    }
  });
  return [...kept, ...grouped].map(({ index, lane, left, more }) => ({
    index,
    lane,
    left,
    more,
  }));
}
