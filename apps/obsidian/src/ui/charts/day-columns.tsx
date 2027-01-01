import { useRef, useState, type ReactNode } from 'react';
import { useCubes } from '@/components/use-cubes';
import { cn } from '@/lib/utils';
import { CubeField, type CubeLayer } from './cube-field.tsx';
import {
  clearSpot,
  cubesFor,
  cubeWorth,
  dayLabels,
  daySlots,
  fillBlocks,
  grownDays,
  type Block,
} from './cube-plot.ts';
import { ReadingLabel, ReadingStatus } from './reading-label.tsx';
import { ChartData, type ChartTable } from './chart-data.tsx';
import { useReading } from './use-reading.ts';
import { charsOf } from '@/lib/chars';

/** Rows under the plot for the day numbers. */
const AXIS = 3;

export type DayColumn = Readonly<{
  id: string;
  /** The day of the month, under the column. */
  day: number;
  /** Minor units; null for a day still ahead. */
  value: number | null;
  /** Passed the limit: the cubes above it are `negative`. */
  over: boolean;
  /** The day's own limit, where it is not the same for every day. */
  limit?: number;
  /** The day and its exact figure, read under the pointer. */
  reading: string;
}>;

export type DayColumnsProps = Readonly<{
  days: readonly DayColumn[];
  /** Index of today; -1 when it is not among the days. */
  today: number;
  /** The even daily pace, or any other daily limit, and its label. */
  limit?: Readonly<{ value: number; label: string }>;
  /** The summary read by assistive technology. */
  label: string;
  table: ChartTable;
  /**
   * Key figures to stand above or beside the plot. They get what one cube is
   * worth (minor units; 0 with nothing to measure) as the plot decides it.
   */
  children?: (worth: number) => ReactNode;
  /** Cubes kept for the figures beside the plot; they stand above it at 0. */
  aside?: number;
  className?: string;
  plotClassName?: string;
}>;

/**
 * The days that an entry has just added to, with what they were at before:
 * their new cubes come in by themselves, and the plot stays as it is.
 */
function useGrown(days: readonly DayColumn[]): ReadonlyMap<string, number> {
  const [seen, setSeen] = useState(() => ({
    days,
    grown: grownDays(days, days),
  }));
  const same =
    seen.days.length === days.length &&
    days.every((day, i) => {
      const before = seen.days[i];
      return before?.id === day.id && before.value === day.value;
    });
  if (same) return seen.grown;
  const grown = grownDays(seen.days, days);
  setSeen({ days, grown });
  return grown;
}

/**
 * One column of cubes a day against a dashed line. Every cube is worth the
 * same; a day fills left to right and then up. Days ahead are unlit, a step
 * brighter up to the line.
 */
export function DayColumns({
  days,
  today,
  limit,
  label,
  table,
  children,
  aside = 0,
  className,
  plotClassName,
}: DayColumnsProps) {
  const grown = useGrown(days);
  const room = useRef<HTMLDivElement>(null);
  const plot = useRef<HTMLDivElement>(null);
  const { width } = useCubes(room);
  const { height, size } = useCubes(plot);
  const beside = aside > 0;
  const { start, count, slot, wide } = daySlots(
    days.length,
    Math.max(0, width - aside),
    today,
  );
  const shown = days.slice(start, start + count);
  const rows = Math.max(0, height - AXIS);
  const most = rows * wide;
  const line = Math.max(0, limit?.value ?? 0);
  const lineOf = (day: DayColumn) =>
    limit === undefined ? 0 : Math.max(0, day.limit ?? line);
  // Air over the tallest day, and over the line for its label.
  const worth = cubeWorth(
    Math.max(
      line * 1.2,
      ...days.map((d) => lineOf(d) * 1.05),
      ...days.map((d) => (d.value ?? 0) * 1.04),
    ),
    most,
  );
  // The gap after the last day is not part of the plot.
  const columns = count === 0 ? 0 : count * slot - (slot - wide);
  const todayAt = today - start;
  const reading = useReading<HTMLDivElement>({
    count,
    start: todayAt >= 0 && todayAt < count ? todayAt : count - 1,
    locate: (x) =>
      count === 0
        ? null
        : Math.min(count - 1, Math.max(0, Math.floor(x / (slot * size)))),
  });
  const read = reading.at === null ? undefined : shown[reading.at];

  const field: Block[] = [];
  const ahead: Block[] = [];
  const lit: Block[] = [];
  const now: Block[] = [];
  const over: Block[] = [];
  const pointed: Block[] = [];
  const added: CubeLayer[] = [];
  const cubesOf = (value: number) => (worth === 0 ? 0 : value / worth);
  shown.forEach((day, index) => {
    const column = index * slot;
    const limitCubes = cubesOf(lineOf(day));
    field.push([column, 0, wide, rows]);
    if (index === reading.at) pointed.push([column, 0, wide, rows]);
    else if (index === todayAt) ahead.push([column, 0, wide, rows]);
    if (day.value === null) {
      ahead.push(
        ...fillBlocks(
          column,
          wide,
          0,
          Math.min(rows, Math.round(limitCubes / wide)) * wide,
        ),
      );
      return;
    }
    const cubes = cubesFor(day.value, worth, most);
    // A day over the line shows it even when rounding would hide it.
    const within = day.over
      ? Math.max(0, Math.min(cubes - 1, Math.ceil(limitCubes)))
      : cubes;
    const was = grown.get(day.id);
    // Up to here the column stood already.
    const stood = was === undefined ? cubes : cubesFor(was, worth, most);
    const light = (blocks: Block[], fill: string, from: number, to: number) => {
      const split = Math.max(from, Math.min(stood, to));
      blocks.push(...fillBlocks(column, wide, from, split));
      if (split < to)
        added.push({
          id: `${day.id} ${String(day.value)} ${fill}`,
          fill: `var(--${fill})`,
          blocks: fillBlocks(column, wide, split, to),
          motion: 'added',
        });
    };
    if (index === todayAt) light(now, 'primary', 0, within);
    else light(lit, 'text', 0, within);
    light(over, 'negative', within, cubes);
  });
  const layers: CubeLayer[] = [
    { id: 'field', fill: 'var(--chart-field)', blocks: field },
    { id: 'ahead', fill: 'var(--card-raised)', blocks: ahead },
    { id: 'pointed', fill: 'var(--outline)', blocks: pointed },
    { id: 'lit', fill: 'var(--text)', blocks: lit, motion: 'plot' },
    { id: 'now', fill: 'var(--primary)', blocks: now, motion: 'plot' },
    { id: 'over', fill: 'var(--negative)', blocks: over, motion: 'plot' },
    ...added,
  ];
  const labelled = dayLabels(
    shown.map((d) => d.day),
    slot,
    todayAt,
  );
  const rowsOf = (value: number) => Math.min(rows, cubesOf(value) / wide);
  const lineRows = rowsOf(line);
  // One stretch of line for the days that share a limit.
  const stretches: { from: number; to: number; rows: number }[] = [];
  shown.forEach((day, index) => {
    const at = rowsOf(lineOf(day));
    const from = index * slot;
    const to = Math.min(columns, from + slot);
    const last = stretches.at(-1);
    if (last !== undefined && Math.abs(last.rows - at) * size < 1) last.to = to;
    else stretches.push({ from, to, rows: at });
  });
  const labelRow = Math.max(0, Math.min(rows - 2, Math.ceil(lineRows + 0.1)));
  const labelWide = charsOf(limit?.label ?? '').length + 1;
  const labelLeft = clearSpot(
    shown.map((d) => Math.ceil(cubesFor(d.value ?? 0, worth, most) / wide)),
    slot,
    labelWide,
    columns,
    labelRow,
  );
  const u = (cubes: number) => `calc(var(--u) * ${String(cubes)})`;

  return (
    <div
      ref={room}
      className={cn(
        'relative flex min-w-0 gap-x-2',
        !beside && 'flex-col',
        className,
      )}
    >
      {beside ? null : children?.(worth)}
      <div
        className={cn(
          'relative min-h-0 min-w-0',
          beside ? 'shrink-0' : 'flex-1',
          plotClassName,
        )}
        style={beside ? { width: u(columns) } : undefined}
      >
        <div
          {...reading.props}
          role="img"
          aria-label={label}
          className="absolute inset-y-0 left-0"
          style={{ width: u(columns) }}
        >
          <div ref={plot} className="absolute inset-0">
            <div
              className="absolute inset-x-0 bottom-6"
              style={{ height: u(rows) }}
            >
              <CubeField
                columns={columns}
                rows={rows}
                size={size}
                layers={layers}
                field={false}
              />
              {limit === undefined || worth === 0 ? null : (
                <>
                  {stretches.map((stretch) => (
                    <span
                      key={stretch.from}
                      aria-hidden="true"
                      className="absolute h-0.5 bg-[repeating-linear-gradient(to_right,var(--primary)_0_calc(var(--u)/2),#0000_0_var(--u))]"
                      // On a whole pixel, or it blurs. Two of them: one reads
                      // as grey.
                      style={{
                        left: u(stretch.from),
                        width: u(stretch.to - stretch.from),
                        bottom: Math.max(
                          0,
                          Math.round(stretch.rows * size) - 1,
                        ),
                      }}
                    />
                  ))}
                  <span
                    aria-hidden="true"
                    className="absolute max-w-full truncate bg-canvas text-right leading-[calc(var(--u)*2)] text-primary"
                    style={{
                      left: u(labelLeft),
                      width: u(Math.min(labelWide, columns)),
                      bottom: u(labelRow),
                    }}
                  >
                    {limit.label}
                  </span>
                </>
              )}
              {read === undefined || reading.at === null ? null : (
                <ReadingLabel
                  share={count < 2 ? 0 : reading.at / (count - 1)}
                  bottom={Math.max(0, rows - 3)}
                >
                  {read.reading}
                </ReadingLabel>
              )}
            </div>
            <div
              aria-hidden="true"
              className="absolute inset-x-0 bottom-0 h-6 text-text-muted"
            >
              {shown.map((day, index) =>
                labelled[index] === true ? (
                  <span
                    key={day.id}
                    className={cn(
                      'absolute top-0 flex h-6 justify-center',
                      index === todayAt &&
                        'bg-primary font-semibold text-on-primary',
                    )}
                    style={{
                      width: u(3),
                      // Centred on its column, inside the plot.
                      left: u(
                        Math.max(
                          -0.5,
                          Math.min(
                            columns - 2.5,
                            index * slot + (wide - 3) / 2,
                          ),
                        ),
                      ),
                    }}
                  >
                    {day.day}
                  </span>
                ) : null,
              )}
            </div>
          </div>
        </div>
      </div>
      {beside ? children?.(worth) : null}
      <ReadingStatus>{read?.reading}</ReadingStatus>
      <ChartData table={table} />
    </div>
  );
}
