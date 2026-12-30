import { useRef } from 'react';
import { useCubes } from '@/components/use-cubes';
import { cn } from '@/lib/utils';
import { CubeField } from './cube-field.tsx';
import { apart, columnOf, fitLabels } from './cube-plot.ts';
import { timelineLanes } from './math.ts';
import { charsOf } from '@/lib/chars';

// The cycle-day axis (docs/ui.md §4), one row of cubes. Positions are days;
// nothing here derives money. Marks carry the colour; labels use `text` or
// muted only.

export type TimelineEvent = Readonly<{
  id: string;
  /** Zero-based cycle day. */
  day: number;
  kind: 'bill' | 'payday';
  /** Short text, e.g. "Rent". Hidden on phone. */
  label: string;
  /** Short text after the label, e.g. "$950". Hidden on phone. */
  detail?: string;
  /** Bills only: a paid bill is muted. */
  paid?: boolean;
}>;

export type TimelineProps = Readonly<{
  /** Cycle length in days. */
  days: number;
  /** Zero-based day of the cycle that is today (passed in, never read). */
  today: number;
  events: readonly TimelineEvent[];
  /** Date label for a cycle day, e.g. "Oct 9". */
  dayLabel: (day: number) => string;
  /** Summary for assistive technology. */
  label: string;
  className?: string;
}>;

/** Axis ticks: the first day, the last, and about every `step` between. */
export function tickDays(days: number, step = 7): number[] {
  if (days <= 0) return [];
  const last = days - 1;
  const ticks: number[] = [];
  for (let day = 0; day < last; day += step) ticks.push(day);
  ticks.push(last);
  // Drop a penultimate tick that would sit on top of the last label.
  const prev = ticks[ticks.length - 2];
  if (prev !== undefined && last - prev < step / 2) ticks.splice(-2, 1);
  return ticks;
}

/** Labels on the first and last day grow inwards so they stay in the tile. */
export function anchorOf(day: number, days: number): 'start' | 'mid' | 'end' {
  if (day <= 0) return 'start';
  if (day >= days - 1) return 'end';
  return 'mid';
}

// Rows of the band, in cubes from the axis: a mark sits against the axis, and
// its label on one of four lines further out, nearest first and above and
// below in turn. Labels with no room are counted in a neighbour's `+n`; the
// summary and the list under the axis still name every bill. A phone has the
// marks only.
const MARK = { up: -1, down: 1 } as const;
const LINES = [-3, 2, -5, 4] as const;

const textOf = (e: TimelineEvent) =>
  e.detail === undefined ? e.label : `${e.label} ${e.detail}`;

export function Timeline({
  days,
  today,
  events,
  dayLabel,
  label,
  className,
}: TimelineProps) {
  const lanes = timelineLanes(
    events.map((e) => ({ id: e.id, day: e.day })),
    days,
  );
  const byId = new Map(events.map((e) => [e.id, e]));
  const summary = `${label}: ${events
    .map(
      (e) =>
        `${e.label}${e.detail === undefined ? '' : ` ${e.detail}`}${e.paid === true ? ' (paid)' : ''} ${dayLabel(e.day)}`,
    )
    .join(', ')}`;
  const ref = useRef<HTMLDivElement>(null);
  const { width, size } = useCubes(ref);
  const last = Math.max(0, days - 1);
  const column = (day: number) => columnOf(day, [0, last], width);
  // A whole cube, in the middle of which the labels stand.
  const at = (day: number, by = 0) =>
    `calc(var(--u) * ${String(column(day) + by)})`;
  const row = (rows: number) =>
    `calc(var(--axis) + var(--u) * ${String(rows)})`;
  const placed = lanes.flatMap((lane) => {
    const event = byId.get(lane.id);
    if (event === undefined) return [];
    return [{ event, side: lane.side, level: lane.level }];
  });
  // One cube is one character. A text on the first or last day grows inwards,
  // any other is centred on its day.
  const startOf = (day: number, length: number) => {
    const anchor = anchorOf(day, days);
    if (anchor === 'start') return column(day);
    if (anchor === 'end') return column(day) + 1 - length;
    return Math.round(column(day) + 0.5 - length / 2);
  };
  // Dates that would touch are left out; the ends of the cycle stay.
  const dates = tickDays(days).map((day) => {
    const text = dayLabel(day);
    const length = charsOf(text).length;
    return { day, text, length, left: startOf(day, length) };
  });
  const dated = apart(
    dates.map((d) => d.left),
    dates.map((d) => d.length),
    width,
    [0, dates.length - 1, ...dates.keys()],
  );
  const labels = fitLabels(
    placed.map(({ event, side, level }) => {
      const length = charsOf(textOf(event)).length;
      return {
        left: startOf(event.day, length),
        length,
        lane: level * 2 + (side === 'up' ? 0 : 1),
        keep: event.kind === 'payday',
      };
    }),
    LINES.length,
    width,
  );
  return (
    <div
      role="img"
      aria-label={summary}
      className={cn(
        'relative h-31 [--axis:calc(var(--u)*5)] compact:h-13 compact:[--axis:calc(var(--u)*1)]',
        className,
      )}
    >
      {/* The axis: days gone, today, days ahead. */}
      <div
        ref={ref}
        className="absolute inset-x-0 h-2"
        style={{ top: 'var(--axis)' }}
      >
        <CubeField
          columns={width}
          rows={1}
          size={size}
          field={false}
          layers={[
            {
              id: 'ahead',
              fill: 'var(--card-raised)',
              blocks: [[0, 0, width, 1]],
            },
            {
              id: 'gone',
              fill: 'var(--text)',
              blocks: [[0, 0, column(today), 1]],
            },
            {
              id: 'today',
              fill: 'var(--primary)',
              blocks: [[column(today), 0, 1, 1]],
            },
          ]}
        />
      </div>
      {dates.map((date, index) =>
        dated.has(index) ? (
          <div
            key={date.day}
            className="absolute bottom-0 whitespace-nowrap text-text-muted"
            style={{ left: `calc(var(--u) * ${String(date.left)})` }}
          >
            {date.text}
          </div>
        ) : null,
      )}
      {placed.map(({ event, side }) => (
        <span
          key={event.id}
          aria-hidden="true"
          className={cn(
            'absolute size-2 bg-clip-content pr-px pb-px',
            event.kind === 'payday'
              ? 'bg-positive'
              : event.paid === true
                ? 'bg-outline'
                : 'bg-warning',
          )}
          style={{ left: at(event.day), top: row(MARK[side]) }}
        />
      ))}
      {labels.map(({ index, lane, left, more }) => {
        const event = placed[index]?.event;
        if (event === undefined) return null;
        return (
          <span
            key={event.id}
            data-slot="timeline-label"
            aria-hidden="true"
            className="absolute leading-[calc(var(--u)*2)] whitespace-nowrap text-text-muted compact:hidden"
            style={{
              left: `calc(var(--u) * ${String(left)})`,
              top: row(LINES[lane] ?? LINES[0]),
            }}
          >
            {textOf(event)}
            {more === 0 ? null : ` +${String(more)}`}
          </span>
        );
      })}
    </div>
  );
}
