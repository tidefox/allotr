import { useRef, type CSSProperties, type PointerEvent } from 'react';
import { shareText } from '@/lib/share-text';
import { cn } from '@/lib/utils';
import { clampFraction, cubeShares, partAt, percent } from './cubes.ts';
import { useFill } from './first-look.ts';
import { tileSpanClass, type TileSpan } from './layout.tsx';
import { useCubes } from './use-cubes.ts';

// Marks in whole cubes (ADR 0041, docs/ui.md §4). They draw fractions the
// caller got from the server and never derive money. A cube shows the shape;
// the exact value is written beside the mark or in its accessible name.

/**
 * One row of cubes: a budget used, money left, a share of the largest. Lit
 * cubes are `text`; a state colour only when it means something.
 */
export function Bar({
  value,
  pace,
  over = false,
  near = false,
  before,
  label,
  className,
  fillClassName = 'bg-text',
}: {
  value: number;
  /** Days elapsed ÷ cycle length, drawn as a 2 px `primary` tick. */
  pace?: number | undefined;
  /** Over budget fills with `negative`. */
  over?: boolean;
  /** Nearly used up (see `isNearLimit`): fills with `warning`, a mark, not text. */
  near?: boolean;
  /** A larger earlier value: the part gone since is lit in `negative`. */
  before?: number | undefined;
  label: string;
  className?: string;
  /** The lit cubes: `positive` for money left. */
  fillClassName?: string;
}) {
  const fraction = clampFraction(value);
  const filling = useFill().fills && 'cubes-filling';
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(fraction * 100)}
      className={cn('w-full', className)}
    >
      <div className="cubes-fit relative">
        <div className="cubes relative h-2 bg-card-raised">
          {before === undefined || clampFraction(before) === 0 ? null : (
            <div
              className={cn(
                'cubes-lit absolute inset-y-0 left-0 min-w-2 bg-negative',
                filling,
              )}
              style={{ '--w': percent(clampFraction(before)) } as CSSProperties}
            />
          )}
          {fraction === 0 ? null : (
            <div
              className={cn(
                'cubes-lit relative h-full min-w-2',
                filling,
                over ? 'bg-negative' : near ? 'bg-warning' : fillClassName,
              )}
              style={{ '--w': percent(fraction) } as CSSProperties}
            />
          )}
        </div>
        {pace === undefined ? null : (
          <div
            aria-hidden="true"
            className="absolute -inset-y-1 -ml-0.5 box-content w-0.5 border-x border-canvas bg-primary"
            style={{ left: percent(pace) }}
          />
        )}
      </div>
    </div>
  );
}

export type SeriesColor =
  | 'series-1'
  | 'series-2'
  | 'series-3'
  | 'series-4'
  | 'series-5'
  | 'series-6'
  | 'series-7'
  | 'series-8';

export const seriesBg: Record<SeriesColor, string> = {
  'series-1': 'bg-series-1',
  'series-2': 'bg-series-2',
  'series-3': 'bg-series-3',
  'series-4': 'bg-series-4',
  'series-5': 'bg-series-5',
  'series-6': 'bg-series-6',
  'series-7': 'bg-series-7',
  'series-8': 'bg-series-8',
};

/** A fill: a series, or a role for marks (spent, paid, reserved, free money). */
export type FillColor =
  SeriesColor | 'text' | 'outline' | 'reserved' | 'success';

export const fillBg: Record<FillColor, string> = {
  ...seriesBg,
  text: 'bg-text',
  outline: 'bg-outline',
  reserved: 'bg-reserved',
  success: 'bg-success',
};

/**
 * A fill stepped back toward `canvas` (an opaque mix, never alpha), for the
 * marks that are not the one under the pointer.
 */
export function dimmed(color: FillColor): string {
  return `color-mix(in srgb, var(--${color}) 30%, var(--canvas))`;
}

/** The cube before a name in a legend, in the colour of its mark. */
export function Cube({
  color,
  dim = false,
}: {
  color: FillColor;
  dim?: boolean;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn('inline-block size-2 shrink-0', fillBg[color])}
      style={dim ? { backgroundColor: dimmed(color) } : undefined}
    />
  );
}

/** Series colours for icons and marks (never text: they are fitted 3:1). */
export const seriesText: Record<SeriesColor, string> = {
  'series-1': 'text-series-1',
  'series-2': 'text-series-2',
  'series-3': 'text-series-3',
  'series-4': 'text-series-4',
  'series-5': 'text-series-5',
  'series-6': 'text-series-6',
  'series-7': 'text-series-7',
  'series-8': 'text-series-8',
};

export type ShareSegment = Readonly<{
  id: string;
  label: string;
  fraction: number;
  /** The share in basis points from the server; read out instead of a ratio. */
  shareBp?: number;
  color: FillColor;
}>;

/**
 * Parts of a whole, every cube filled, for pools, categories and the cycle's
 * money. The cubes run down each column, then on to the next.
 */
export function ShareBar({
  segments,
  label,
  rows = 1,
  className,
  activeId,
  onActive,
}: {
  segments: readonly ShareSegment[];
  label: string;
  /** Cubes tall: more rows show smaller shares. */
  rows?: 1 | 2 | 3;
  className?: string;
  /** The segment to keep at full colour (the rest step back), e.g. the one its legend item is under. */
  activeId?: string | null;
  /** Called with a segment's id as the pointer enters it, `null` as it leaves. */
  onActive?: (id: string | null) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const { width, size } = useCubes(ref);
  const { fills, look } = useFill();
  const cubes = cubeShares(
    segments.map((s) => clampFraction(s.fraction)),
    width * rows,
  );
  const summary = segments
    .map(
      (s) =>
        `${s.label} ${
          s.shareBp === undefined
            ? `${String(Math.round(clampFraction(s.fraction) * 100))}%`
            : shareText(s.shareBp)
        }`,
    )
    .join(', ');
  const starts = cubes.map((_, i) =>
    cubes.slice(0, i).reduce((a, b) => a + b, 0),
  );
  const path = (index: number) => {
    const side = size - 1;
    let d = '';
    for (let n = 0; n < (cubes[index] ?? 0); n++) {
      const at = (starts[index] ?? 0) + n;
      d += `M${String(Math.floor(at / rows) * size)} ${String((at % rows) * size)}h${String(side)}v${String(side)}h${String(-side)}z`;
    }
    return d;
  };
  const over = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const cell = (at: number, from: number) => Math.floor((at - from) / size);
    const at =
      cell(event.clientX, box.left) * rows + cell(event.clientY, box.top);
    onActive?.(segments[partAt(cubes, at)]?.id ?? null);
  };
  return (
    <div
      ref={ref}
      role="img"
      aria-label={`${label}: ${summary}`}
      className={cn('w-full', className)}
      style={{ height: `calc(var(--u) * ${String(rows)})` }}
    >
      <svg
        key={look}
        aria-hidden="true"
        width={width * size}
        height={rows * size}
        shapeRendering="crispEdges"
        className="block"
        // One step for each column of cubes.
        style={
          width === 0 || !fills
            ? undefined
            : {
                animation: `share-fill var(--dur-data) steps(${String(width)}, end)`,
              }
        }
        {...(onActive === undefined
          ? {}
          : {
              onPointerMove: over,
              onPointerLeave: () => {
                onActive(null);
              },
            })}
      >
        {segments.map((s, index) => (
          <path
            key={s.id}
            d={path(index)}
            style={{
              fill:
                activeId != null && s.id !== activeId
                  ? dimmed(s.color)
                  : `var(--${s.color})`,
            }}
          />
        ))}
      </svg>
    </div>
  );
}

/** A content-shaped placeholder; the fill steps between two tiers. */
export function Skeleton({
  width,
  height = '1em',
  className,
}: {
  width?: string;
  height?: string;
  className?: string;
}) {
  return (
    <div
      aria-hidden="true"
      className={cn('skeleton', className)}
      style={{ width: width ?? '100%', height }}
    />
  );
}

/**
 * A skeleton tile: title bar and a few rows, shown while a tile loads. Give
 * it the tile's `span` so the grid does not shift when the data arrives.
 */
export function SkeletonTile({
  rows = 3,
  span = 1,
  tileRows = 1,
}: {
  rows?: number;
  span?: TileSpan;
  /** Grid rows the tile it stands in for spans. */
  tileRows?: 1 | 2;
}) {
  return (
    <section
      aria-busy="true"
      aria-label="Loading"
      className={cn(
        'flex min-w-0 flex-col bg-canvas',
        tileSpanClass(span, tileRows),
      )}
    >
      <div className="flex h-bar shrink-0 items-center px-pad">
        <Skeleton width="30%" />
      </div>
      <div className="px-pad pb-2">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="flex h-row items-center">
            <Skeleton width={i === 0 ? '60%' : '90%'} />
          </div>
        ))}
      </div>
    </section>
  );
}
