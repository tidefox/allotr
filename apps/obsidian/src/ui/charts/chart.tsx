import { chars } from '@/components/row-columns';
import { useRef, type CSSProperties } from 'react';
import { type SeriesColor } from '@/components/bars';
import { useCubes } from '@/components/use-cubes';
import { cn } from '@/lib/utils';
import { ChartData, type ChartTable } from './chart-data.tsx';
import {
  corners,
  domainOf,
  plotLine,
  readingsOf,
  toPercent,
  type BandPoint,
  type Domain,
} from './chart-model.ts';
import { CubeField, type CubeLayer } from './cube-field.tsx';
import {
  apart,
  areaCubes,
  bandCubes,
  columnOf,
  rowOf,
  spreadLabels,
} from './cube-plot.ts';
import type { Point } from './math.ts';
import { ReadingLabel, ReadingStatus } from './reading-label.tsx';
import { useReading } from './use-reading.ts';
import { charsOf } from '@/lib/chars';

export type { ChartTable } from './chart-data.tsx';

// Line and area chart (docs/ui.md §4). The plot is as many whole cubes as
// there is room for. Areas are cubes, thin lines live in a stretched SVG over
// them, and all text is HTML. Fills are opaque, and series colours never
// colour text.

/** A mark's colour: a series, `text`, or `negative` for a debt. */
export type ChartColor = SeriesColor | 'text' | 'negative';

export const seriesStroke: Record<ChartColor, string> = {
  'series-1': 'stroke-series-1',
  'series-2': 'stroke-series-2',
  'series-3': 'stroke-series-3',
  'series-4': 'stroke-series-4',
  'series-5': 'stroke-series-5',
  'series-6': 'stroke-series-6',
  'series-7': 'stroke-series-7',
  'series-8': 'stroke-series-8',
  text: 'stroke-text',
  negative: 'stroke-negative',
};

const markerBg: Record<ChartColor, string> = {
  'series-1': 'bg-series-1',
  'series-2': 'bg-series-2',
  'series-3': 'bg-series-3',
  'series-4': 'bg-series-4',
  'series-5': 'bg-series-5',
  'series-6': 'bg-series-6',
  'series-7': 'bg-series-7',
  'series-8': 'bg-series-8',
  text: 'bg-text',
  negative: 'bg-negative',
};

/** An opaque mix of the series colour into `canvas`, at 16 % by default. */
export function areaFill(color: ChartColor, percent = 16): string {
  return `color-mix(in srgb, var(--${color}) ${String(percent)}%, var(--canvas))`;
}

export type ChartSeries = Readonly<{
  id: string;
  label: string;
  color: ChartColor;
  /** x and y in the caller's units (y in minor units). */
  points: readonly Point[];
  /**
   * Draw it in cubes instead of as a thin line: `true` is a line of cubes
   * over a faint area, for a balance; `solid` fills the area, for a total
   * that grows from zero; `line` draws no area, for several series at once.
   */
  area?: boolean | 'solid' | 'line';
  /** Pre-formatted value shown at the end marker. */
  endLabel?: string;
  /** False leaves out the end marker (a plain history line). */
  marker?: boolean;
  /** A projection rather than a record: `outline` cubes, or a dotted line. */
  dashed?: boolean;
  /** A range drawn in cubes behind the line, such as a forecast's 80 % range. */
  band?: readonly BandPoint[];
  /**
   * What reading a point says, one per point in `points` order. It snaps to
   * the nearest real x and reads the labels of every series there, never a
   * value between two points. No labels, no reading for the series.
   */
  hoverLabels?: readonly string[];
}>;

export type ChartTick = Readonly<{ value: number; label: string }>;

export type ChartProps = Readonly<{
  /** The summary read by assistive tech. */
  label: string;
  series: readonly ChartSeries[];
  yTicks: readonly ChartTick[];
  xTicks: readonly ChartTick[];
  /** Names the x being read, ahead of the series' labels. */
  readingTitle?: (x: number) => string | undefined;
  xDomain?: Domain;
  yDomain?: Domain;
  /**
   * A dashed `primary` line for a pace or a limit; with an `endLabel` it gets
   * that label at its end.
   */
  reference?: Readonly<{ points: readonly Point[]; endLabel?: string }>;
  /** Today: a brighter column at an x value, with an optional top label. */
  today?: Readonly<{ x: number; label?: string }>;
  /**
   * The plot's design height in px at 600–999 px frames (`--h`); it scales
   * by 0.75 on phones, 1.75 from 1000 and 2 from 1400 px.
   */
  height?: number;
  /** Grow to fill a flex column, with `height` as the least. */
  grow?: boolean;
  /** End labels in a column right of the plot, for lines that end close. */
  labelsBeside?: boolean;
  /** Height classes for the plot, in place of those `height` gives. */
  plotClassName?: string;
  /** The data as text, for people who cannot see the plot. */
  table: ChartTable;
  className?: string;
}>;

/** The fills of a series in cubes: its line and the area under it. */
function areaFills(s: ChartSeries): { edge: string; body: string | null } {
  const color = `var(--${s.color})`;
  if (s.area === 'line') return { edge: color, body: null };
  if (s.area === 'solid') return { edge: color, body: color };
  return { edge: color, body: areaFill(s.color, 26) };
}

/**
 * A plot on a field of unlit cubes. A series with an `area` is drawn in
 * cubes; one without is a thin line, for points too far apart to read in
 * cubes. Labels are type beside the marks.
 */
export function Chart({
  label,
  series,
  yTicks,
  xTicks,
  readingTitle,
  xDomain,
  yDomain,
  reference,
  today,
  height,
  grow = false,
  labelsBeside = false,
  plotClassName,
  table,
  className,
}: ChartProps) {
  const plot = useRef<HTMLDivElement>(null);
  const { width: columns, height: rows, size } = useCubes(plot);
  const points = series.flatMap((s) => s.points);
  const referenceEnd = reference?.points.at(-1);
  const x =
    xDomain ??
    domainOf(
      points.map((p) => p.x),
      [
        ...xTicks.map((t) => t.value),
        ...(reference?.points.map((p) => p.x) ?? []),
      ],
    );
  const y =
    yDomain ??
    domainOf(
      points.map((p) => p.y),
      [
        ...yTicks.map((t) => t.value),
        ...(reference?.points.map((p) => p.y) ?? []),
      ],
    );

  const readable = readingsOf(series, readingTitle);
  const todayX = today?.x;
  const startAt = readable.findIndex((r) => r.x === todayX);
  const reading = useReading<HTMLDivElement>({
    count: readable.length,
    start: startAt < 0 ? readable.length - 1 : startAt,
    locate: (px, width) => {
      const at = x[0] + (px / width) * (x[1] - x[0]);
      let best: number | null = null;
      let gap = Infinity;
      readable.forEach((r, index) => {
        if (Math.abs(r.x - at) >= gap) return;
        gap = Math.abs(r.x - at);
        best = index;
      });
      return best;
    },
  });
  const read = reading.at === null ? undefined : readable[reading.at];

  const layers: CubeLayer[] = [];
  const lines: ChartSeries[] = [];
  const todayColumn =
    today === undefined ? null : columnOf(today.x, x, columns);
  if (todayColumn !== null)
    layers.push({
      id: 'today',
      fill: 'var(--card-raised)',
      blocks: [[todayColumn, 0, 1, rows]],
    });
  for (const s of series)
    if (s.band !== undefined)
      layers.push({
        id: `${s.id}-band`,
        fill: 'var(--card-raised)',
        blocks: bandCubes(s.band, x, y, columns, rows),
      });
  const inCubes = series.some((s) => s.area !== undefined && s.area !== false);
  for (const s of series) {
    const cubes = s.area !== undefined && s.area !== false;
    if (!cubes && !(s.dashed === true && inCubes)) {
      lines.push(s);
      continue;
    }
    const { edge, body } = areaCubes(s.points, x, y, columns, rows);
    if (!cubes) {
      layers.push({ id: s.id, fill: 'var(--outline)', blocks: edge });
      continue;
    }
    const fills = areaFills(s);
    if (fills.body !== null)
      layers.push({ id: `${s.id}-area`, fill: fills.body, blocks: body });
    layers.push({ id: s.id, fill: fills.edge, blocks: edge });
    // Today's column is the accent, as on the daily columns.
    if (s.area === 'solid' && todayColumn !== null)
      layers.push({
        id: `${s.id}-today`,
        fill: 'var(--primary)',
        blocks: [...body, ...edge].filter(([column]) => column === todayColumn),
      });
  }
  if (read !== undefined)
    layers.push({
      id: 'read',
      fill: 'var(--primary)',
      blocks: read.marks.map(
        (p) => [columnOf(p.x, x, columns), rowOf(p.y, y, rows), 1, 1] as const,
      ),
    });
  const ends = [
    ...series.flatMap((s) => {
      const end = lastPoint(s.points);
      return end === undefined || s.marker === false
        ? []
        : [{ id: s.id, end, text: s.endLabel, mark: markerBg[s.color] }];
    }),
    ...(reference?.endLabel === undefined || referenceEnd === undefined
      ? []
      : [
          {
            id: 'reference',
            end: referenceEnd,
            text: reference.endLabel,
            mark: null,
          },
        ]),
  ].map((e) => ({
    ...e,
    column: columnOf(e.end.x, x, columns),
    row: rowOf(e.end.y, y, rows),
  }));
  const named = ends.flatMap((e) => {
    if (e.text === undefined) return [];
    const width = charsOf(e.text).length + 1;
    // Ends at its mark when there is room for it, else starts there.
    const left = labelsBeside
      ? columns
      : e.column + 1 >= width
        ? e.column + 1 - width
        : Math.min(e.column, columns - width);
    return [
      {
        ...e,
        text: e.text,
        left,
        width,
        bottom: labelsBeside ? e.row : e.row + 1,
      },
    ];
  });
  const bottoms = spreadLabels(named, rows);
  const beside = labelsBeside ? Math.max(0, ...named.map((n) => n.width)) : 0;

  // Under their mark, inside the plot. The ends and today come first where
  // there is no room for every one.
  const tickLengths = xTicks.map((t) => charsOf(t.label).length);
  const tickStarts = xTicks.map((t, i) => {
    const long = tickLengths[i] ?? 0;
    const middle = (toPercent(t.value, x, 'x') / 100) * columns;
    return Math.max(0, Math.min(columns - long, middle - long / 2));
  });
  const important = (i: number) =>
    xTicks[i]?.value === todayX
      ? 0
      : i === 0 || i === xTicks.length - 1
        ? 1
        : 2;
  const ticksKept = apart(
    tickStarts,
    tickLengths,
    columns,
    xTicks.map((_, i) => i).sort((a, b) => important(a) - important(b)),
  );

  const longest = Math.max(0, ...yTicks.map((t) => charsOf(t.label).length));
  const plotHeight =
    height === undefined
      ? 'h-32 wide:h-56 @min-[1400px]/frame:h-64'
      : grow
        ? 'min-h-[calc(var(--h)*0.75)] medium:min-h-(--h) wide:min-h-[calc(var(--h)*1.75)] @min-[1400px]/frame:min-h-[calc(var(--h)*2)]'
        : 'h-[calc(var(--h)*0.75)] medium:h-(--h) wide:h-[calc(var(--h)*1.75)] @min-[1400px]/frame:h-[calc(var(--h)*2)]';
  const percent = (value: number, domain: Domain, axis: 'x' | 'y') =>
    `${String(toPercent(value, domain, axis))}%`;
  // Whole cubes, from the lower left corner of the space there is.
  const box = {
    width: `calc(var(--u) * ${String(columns)})`,
    height: `calc(var(--u) * ${String(rows)})`,
  };
  const u = (cubes: number) => `calc(var(--u) * ${String(cubes)})`;

  return (
    <div
      className={cn(
        'grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-x-2 px-pad pt-4 pb-2 text-text-muted',
        grow && 'min-h-0 flex-1 grid-rows-[minmax(0,1fr)_auto]',
        className,
      )}
      style={
        height === undefined
          ? undefined
          : ({ '--h': `${String(height / 16)}rem` } as CSSProperties)
      }
    >
      <div
        aria-hidden="true"
        className="relative"
        style={{ width: chars(longest) }}
      >
        <div
          className="absolute inset-x-0 bottom-0"
          style={{ height: box.height }}
        >
          {yTicks.map((t) => (
            <span
              key={t.value}
              className="absolute right-0 -translate-y-1/2 whitespace-nowrap"
              style={{ top: percent(t.value, y, 'y') }}
            >
              {t.label}
            </span>
          ))}
        </div>
      </div>
      <div
        ref={plot}
        className={cn('relative min-w-0', plotHeight, plotClassName)}
        style={beside === 0 ? undefined : { marginRight: u(beside) }}
      >
        <div
          {...reading.props}
          tabIndex={readable.length === 0 ? undefined : 0}
          role="img"
          aria-label={label}
          className="absolute bottom-0 left-0"
          style={box}
        >
          <CubeField
            columns={columns}
            rows={rows}
            size={size}
            layers={layers}
          />
          <svg
            aria-hidden="true"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="absolute inset-0 size-full overflow-visible"
          >
            {lines.map((s) => (
              <path
                key={s.id}
                d={plotLine(s.points, x, y)}
                fill="none"
                className={seriesStroke[s.color]}
                strokeWidth={2}
                {...(s.dashed === true ? { strokeDasharray: '2 4' } : {})}
                vectorEffect="non-scaling-stroke"
              />
            ))}
            {corners(reference?.points ?? []).map(([from, to]) => (
              <line
                key={from.x}
                x1={toPercent(from.x, x, 'x')}
                y1={toPercent(from.y, y, 'y')}
                x2={toPercent(to.x, x, 'x')}
                y2={toPercent(to.y, y, 'y')}
                className="stroke-primary"
                strokeDasharray="4 3"
                vectorEffect="non-scaling-stroke"
                strokeWidth={1.5}
              />
            ))}
          </svg>
          {ends.map(({ id, mark, column, row }) =>
            mark === null ? null : (
              <span
                key={id}
                aria-hidden="true"
                className={cn('absolute size-2', mark)}
                style={{ left: u(column), bottom: u(row) }}
              />
            ),
          )}
          {named.map(({ id, text, left }, index) => (
            <span
              key={id}
              aria-hidden="true"
              className={cn(
                'absolute bg-canvas px-1 leading-[calc(var(--u)*2)] whitespace-nowrap',
                id === 'reference' ? 'text-primary' : 'text-text',
              )}
              style={{ left: u(left), bottom: u(bottoms[index] ?? 0) }}
            >
              {text}
            </span>
          ))}
          {today?.label === undefined || todayColumn === null ? null : (
            <span
              aria-hidden="true"
              className="absolute top-0 -translate-x-1/2 bg-canvas px-1 leading-[calc(var(--u)*2)] text-text"
              style={{ left: u(todayColumn + 0.5) }}
            >
              {today.label}
            </span>
          )}
          {read === undefined ? null : (
            <ReadingLabel
              share={toPercent(read.x, x, 'x') / 100}
              bottom={readingRow(
                Math.max(...read.marks.map((p) => rowOf(p.y, y, rows))),
                rows,
              )}
            >
              {read.text}
            </ReadingLabel>
          )}
        </div>
      </div>
      <ReadingStatus>{read?.text}</ReadingStatus>
      <div
        aria-hidden="true"
        className="relative col-start-2 h-6"
        style={{ width: box.width }}
      >
        {xTicks.map((t, index) =>
          ticksKept.has(index) ? (
            <span
              key={t.value}
              className="absolute top-0 whitespace-nowrap"
              style={{ left: u(tickStarts[index] ?? 0) }}
            >
              {t.label}
            </span>
          ) : null,
        )}
      </div>
      <ChartData table={table} />
    </div>
  );
}

/** The rightmost point. */
function lastPoint(points: readonly Point[]): Point | undefined {
  return points.reduce<Point | undefined>(
    (last, p) => (last === undefined || p.x >= last.x ? p : last),
    undefined,
  );
}

/** Two cubes over the value, or under it near the top. */
function readingRow(row: number, rows: number): number {
  return row + 5 <= rows ? row + 2 : Math.max(0, row - 4);
}

export type LegendItem = Readonly<{
  label: string;
  /** The label is a name the user gave, so it takes the text face. */
  named?: boolean;
  /** Words and figures after the label, in the mono face. */
  after?: string;
  /**
   * A cube (`band` is the same, for a range), a dashed `primary` line, the
   * 2 px `primary` pace tick, or just text.
   */
  mark: 'line' | 'dash' | 'tick' | 'band' | 'none';
  /** A cube's background class, for example `bg-series-1`. */
  color?: string;
}>;

/** The line under a chart naming its marks. */
export function ChartLegend({
  items,
  className,
}: {
  items: readonly LegendItem[];
  className?: string;
}) {
  return (
    <p className={cn('mt-1 flex flex-wrap gap-x-4 text-text-muted', className)}>
      {items.map((item, index) => (
        // Two marks can share a name, so the place is part of the key: with
        // a bare label React keeps a stale twin when the names change.
        <span
          key={`${String(index)}-${item.label}`}
          className="inline-flex items-center gap-2"
        >
          {item.mark === 'none' ? null : (
            <span
              aria-hidden="true"
              className={cn(
                'inline-block',
                item.mark === 'tick'
                  ? 'h-4 w-0.5 bg-primary'
                  : item.mark === 'dash'
                    ? 'w-4 border-t border-dashed border-primary'
                    : cn('size-2', item.color),
              )}
            />
          )}
          {item.named ? (
            <span className="font-ui">{item.label}</span>
          ) : (
            item.label
          )}
          {item.after === undefined ? null : ` ${item.after}`}
        </span>
      ))}
    </p>
  );
}
