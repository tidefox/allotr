import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { charsOf } from '@/lib/chars';

/** A figure of the cycle: its label over the amount, neither ever cut. */
export type CycleFigure = Readonly<{
  id: string;
  label: string;
  figure: string;
  /** Said after the figure in the muted colour: the `/21` of `3/21`. */
  of?: string;
  tone?: 'muted' | 'positive' | 'negative';
  /** The cube before the figure that says what one is worth. */
  cube?: boolean;
}>;

const toneClass = {
  muted: 'text-text-muted',
  positive: 'text-positive',
  negative: 'text-negative',
} as const;

/** How wide a figure is, in cubes: a big character takes one and a half. */
export function figureWidth({ label, figure, of = '', cube }: CycleFigure) {
  const big = charsOf(`${figure}${of}`).length * 1.5 + (cube === true ? 2 : 0);
  return Math.ceil(Math.max(charsOf(label).length, big));
}

/** Key figures in a row that wraps, or one under another beside the plot. */
export function CycleFigures({
  figures,
  stacked = false,
  className,
}: {
  figures: readonly CycleFigure[];
  stacked?: boolean;
  className?: string;
}) {
  return (
    <dl
      className={cn(
        'flex shrink-0',
        stacked
          ? 'flex-col'
          : // A phone spreads a row over the whole width; four go two by two.
            cn(
              'flex-wrap gap-x-8 compact:gap-x-2 compact:[&>*]:grow',
              figures.length === 4 && 'compact:[&>*]:basis-[40%]',
            ),
        className,
      )}
    >
      {figures.map(({ id, label, figure, of, tone, cube }) => (
        <div key={id} className="whitespace-nowrap">
          <dt className="text-text-muted">{label}</dt>
          <dd
            className={cn(
              'flex h-6 items-center text-big font-medium',
              tone !== undefined && toneClass[tone],
            )}
          >
            {cube === true ? <OneCube /> : null}
            {figure}
            {of === undefined ? null : (
              <span className="text-text-muted">{of}</span>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function OneCube(): ReactNode {
  return <span aria-hidden="true" className="mr-2 size-2 shrink-0 bg-text" />;
}
