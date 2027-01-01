import { useRef, type CSSProperties } from 'react';
import { type SeriesColor } from '@/components/bars';
import { useCubes } from '@/components/use-cubes';
import { cn } from '@/lib/utils';
import { CubeField } from './cube-field.tsx';
import {
  columnSlots,
  cubesFor,
  fillBlocks,
  labelsThatFit,
} from './cube-plot.ts';
import { ReadingLabel, ReadingStatus } from './reading-label.tsx';
import { useReading } from './use-reading.ts';
import { charsOf } from '@/lib/chars';

export type ColumnColor =
  SeriesColor | 'text' | 'negative' | 'positive' | 'primary';

export type ColumnDatum = Readonly<{
  id: string;
  /** Height as a fraction of the tallest column the server sent, 0..1. */
  fraction: number;
  /** Pre-formatted value above the column; empty leaves it out. */
  valueLabel: string;
  /** Pre-formatted label below the column. */
  xLabel: string;
  /** `primary` marks the running period. Default `text`. */
  color?: ColumnColor;
  /** What reading the column says; its two labels by default. */
  reading?: string;
}>;

/** Rows kept over the tallest column for its value. */
const HEADROOM = 2;

/**
 * Columns of whole cubes over their unlit field, with the value on top and a
 * label below. A column fills left to right and then up, so a wide one shows
 * small differences. The plot is `height` design px tall and grows to fill a
 * flex column when the tile has room.
 */
export function Columns({
  data,
  label,
  height = 110,
  className,
}: {
  data: readonly ColumnDatum[];
  /** The summary read by assistive tech. */
  label: string;
  /** The plot's design height in px. */
  height?: number;
  className?: string;
}) {
  const plot = useRef<HTMLDivElement>(null);
  const { width, height: rows, size } = useCubes(plot);
  const { count, slot, wide } = columnSlots(data.length, width);
  // The newest are at the end: they stay when there is no room for all.
  const shown = data.slice(data.length - count);
  const most = Math.max(0, rows - HEADROOM) * wide;
  const across = count * slot;
  const reading = useReading<HTMLDivElement>({
    count,
    start: count - 1,
    locate: (x) =>
      count === 0
        ? null
        : Math.min(count - 1, Math.max(0, Math.floor(x / (slot * size)))),
  });
  const cubes = shown.map((d) =>
    cubesFor(Math.min(1, d.fraction) * most, 1, most),
  );
  const left = Math.floor((slot - wide) / 2);
  const readingOf = (d: ColumnDatum) =>
    d.reading ?? `${d.xLabel} ${d.valueLabel}`.trim();
  const read = reading.at === null ? undefined : shown[reading.at];
  const lengths = (pick: (d: ColumnDatum) => string) =>
    shown.map((d) => charsOf(pick(d)).length);
  const values = labelsThatFit(
    lengths((d) => d.valueLabel),
    slot,
    across,
    // The tallest is the one to know.
    cubes,
  );
  const names = labelsThatFit(
    lengths((d) => d.xLabel),
    slot,
    across,
  );
  const u = (n: number) => `calc(var(--u) * ${String(n)})`;
  return (
    <div
      className={cn('flex min-h-0 min-w-0 flex-1 flex-col', className)}
      style={{ '--h': `${String(height / 16)}rem` } as CSSProperties}
    >
      <div ref={plot} className="relative min-h-(--h) flex-1">
        <div
          {...reading.props}
          role="img"
          aria-label={`${label}: ${data.map((d) => `${d.xLabel} ${d.valueLabel}`.trim()).join(', ')}`}
          className="absolute bottom-0 left-0"
          style={{ width: u(across), height: u(rows) }}
        >
          <CubeField
            columns={across}
            rows={rows}
            size={size}
            field={false}
            layers={[
              {
                id: 'field',
                fill: 'var(--chart-field)',
                blocks: shown.map((_, i) => [
                  i * slot + left,
                  0,
                  wide,
                  Math.max(0, rows - HEADROOM),
                ]),
              },
              ...(reading.at === null
                ? []
                : [
                    {
                      id: 'read',
                      fill: 'var(--card-raised)',
                      blocks: [
                        [
                          reading.at * slot + left,
                          0,
                          wide,
                          Math.max(0, rows - HEADROOM),
                        ] as const,
                      ],
                    },
                  ]),
              ...shown.map((d, i) => ({
                id: d.id,
                fill: `var(--${d.color ?? 'text'})`,
                blocks: fillBlocks(i * slot + left, wide, 0, cubes[i] ?? 0),
                motion: 'plot' as const,
              })),
            ]}
          />
          {shown.map((d, i) => {
            const start = values[i];
            return start === null || start === undefined ? null : (
              <span
                key={d.id}
                aria-hidden="true"
                className="absolute leading-[calc(var(--u)*2)] whitespace-nowrap text-text"
                style={{
                  left: u(start),
                  bottom: u(Math.ceil((cubes[i] ?? 0) / wide)),
                }}
              >
                {d.valueLabel}
              </span>
            );
          })}
          {read === undefined || reading.at === null ? null : (
            <ReadingLabel
              share={count < 2 ? 0 : reading.at / (count - 1)}
              bottom={Math.max(0, rows - 3)}
            >
              {readingOf(read)}
            </ReadingLabel>
          )}
        </div>
      </div>
      <div
        aria-hidden="true"
        className="relative h-6 shrink-0 text-text-muted"
        style={{ width: u(across) }}
      >
        {shown.map((d, i) => {
          const start = names[i];
          return start === null || start === undefined ? null : (
            <span
              key={d.id}
              className="absolute top-0 whitespace-nowrap"
              style={{ left: u(start) }}
            >
              {d.xLabel}
            </span>
          );
        })}
      </div>
      <ReadingStatus>{read && readingOf(read)}</ReadingStatus>
    </div>
  );
}
