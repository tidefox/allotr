import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Bar } from './bars.tsx';
import { figureSize } from './cubes.ts';
import { useCubes } from './use-cubes.ts';
import { charsOf } from '@/lib/chars';

const toneClass = {
  muted: 'text-text-muted',
  positive: 'text-positive',
  negative: 'text-negative',
} as const;

export type StatTone = keyof typeof toneClass;

export type Stat = Readonly<{
  label: string;
  figure: ReactNode;
  /** The figure's colour, `text` by default: `negative` for money owed. */
  tone?: StatTone;
  sub?: ReactNode;
  bar?: Readonly<{
    fraction: number;
    label: string;
    /** The lit cubes, `text` by default. */
    fillClassName?: string;
  }>;
  /**
   * On a phone: `hide` drops the pane, `wide` gives it a full row. A phone
   * would otherwise spend a third of its screen on stats before the list.
   */
  phone?: 'hide' | 'wide';
}>;

/** One line, a size smaller when it would be cut. */
function StatFigure({
  className,
  children,
}: {
  className?: string | undefined;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const { width } = useCubes(ref);
  const [chars, setChars] = useState(0);
  useLayoutEffect(() => {
    setChars(charsOf(ref.current?.textContent ?? '').length);
  }, [children]);
  return (
    <div
      ref={ref}
      className={cn(
        'truncate font-medium',
        figureSize(chars, width) === 'text-base' ? 'text-base' : 'text-big',
        'leading-6',
        className,
      )}
    >
      {children}
    </div>
  );
}

/**
 * Up to four figures, each in a pane of its own: two to a row on a phone (one
 * can be hidden or given a row of its own there), all in a row from 600 px.
 */
export function Stats({
  stats,
  className,
}: {
  stats: readonly Stat[];
  className?: string;
}) {
  return (
    <div
      className={cn(
        'grid grid-cols-2 gap-1 medium:auto-cols-fr medium:grid-flow-col medium:grid-cols-none',
        className,
      )}
    >
      {stats.map(({ label, figure, tone, sub, bar, phone }) => (
        <div
          key={label}
          className={cn(
            'min-w-0 bg-canvas px-pad py-1 compact:last:odd:col-span-2',
            phone === 'hide' && 'compact:hidden',
            phone === 'wide' && 'compact:col-span-2',
            // Alone on a row, the sub-line goes beside the label on a phone.
            stats.length === 1 &&
              'compact:grid compact:grid-cols-[minmax(0,1fr)_auto] compact:gap-x-2',
          )}
        >
          <div className="truncate text-text-muted">{label}</div>
          <StatFigure
            className={cn(
              tone && toneClass[tone],
              stats.length === 1 && 'compact:col-span-2',
            )}
          >
            {figure}
          </StatFigure>
          {sub === undefined ? null : (
            <div
              className={cn(
                'truncate text-text-muted',
                stats.length === 1 && 'compact:col-start-2 compact:row-start-1',
              )}
            >
              {sub}
            </div>
          )}
          {bar === undefined ? null : (
            <Bar
              value={bar.fraction}
              label={bar.label}
              {...(bar.fillClassName === undefined
                ? {}
                : { fillClassName: bar.fillClassName })}
              className={cn('my-1', stats.length === 1 && 'compact:col-span-2')}
            />
          )}
        </div>
      ))}
    </div>
  );
}

/**
 * Up to four label-over-figure pairs inside a pane, each as wide as its
 * content. A pair that does not fit goes to the next line, so an amount is
 * never cut off.
 */
export function KeyFigures({
  figures,
}: {
  figures: readonly Readonly<{
    label: string;
    figure: ReactNode;
    /** The figure's colour: `text` by default. */
    tone?: StatTone;
  }>[];
}) {
  return (
    <dl className="flex flex-wrap gap-x-8 compact:gap-x-4">
      {figures.slice(0, 4).map(({ label, figure, tone }) => (
        <div key={label} className="max-w-full min-w-0">
          <dt className="truncate text-text-muted">{label}</dt>
          <dd
            className={cn(
              'truncate text-big font-medium compact:text-base',
              tone !== undefined && toneClass[tone],
            )}
          >
            {figure}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** `14 entries · spent $1,201.60 · …`: one truncated line from server figures. */
export function SummaryLine({
  parts,
  className,
}: {
  parts: readonly ReactNode[];
  className?: string;
}) {
  return (
    <p className={cn('truncate text-text-muted', className)}>
      {parts.flatMap((part, index) =>
        index === 0
          ? [part]
          : [<span key={`sep-${String(index)}`}> · </span>, part],
      )}
    </p>
  );
}
