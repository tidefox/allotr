import type { Money } from '@allotr/shared';
import { useState } from 'react';
import { Cube, ShareBar, type FillColor } from '@/components/bars';
import { shareText } from '@/lib/share-text';
import { formatMoney, type CurrencyDisplay } from '@/lib/format-money';
import { cn } from '@/lib/utils';

// The cycle allocation (docs/ui.md §4, §8 item 1). Every amount and share
// comes from the server; this component only lays them out. It never sums
// segments.

export type AllocationSegment = Readonly<{
  id: string;
  /** "Bills paid", "To savings", "Spent", "other", "Bills set aside", "Free to spend". */
  label: string;
  amount: Money;
  /** The segment's size against the cycle start, 0..1, for the bar only. */
  fraction: number;
  /** The segment's share of the cycle start in basis points, from the server. */
  shareBp: number;
  color: FillColor;
  /** Free money prints its figure in `positive`, or `negative` below zero. */
  positive?: boolean;
}>;

export type AllocationProps = Readonly<{
  /** In display order. */
  segments: readonly AllocationSegment[];
  /** "On-budget left X of Y", both from the server. */
  left: Readonly<{ amount: Money; of: Money }>;
  /** Summary prefix for assistive technology. */
  label: string;
  /** Text before the figures, e.g. "on-budget left". */
  leftLabel: string;
  /** Joins the two figures, e.g. "of". */
  ofLabel: string;
  mode?: CurrencyDisplay;
  locale?: string;
  className?: string;
}>;

export function Allocation({
  segments,
  left,
  label,
  leftLabel,
  ofLabel,
  mode = 'symbol',
  locale,
  className,
}: AllocationProps) {
  // The segment under the pointer, in the bar or in the list below it.
  const [active, setActive] = useState<string | null>(null);
  return (
    <div className={className}>
      <ShareBar
        rows={3}
        segments={segments}
        label={label}
        activeId={active}
        onActive={setActive}
      />
      <ul className="mt-2">
        {segments.map((s) => {
          const dim = active !== null && s.id !== active;
          return (
            <li
              key={s.id}
              className={cn(
                'flex h-row items-center gap-2',
                // Text steps back toward `canvas` like the bar (no alpha).
                dim &&
                  'text-[color-mix(in_srgb,var(--text)_35%,var(--canvas))]',
              )}
              onPointerEnter={() => {
                setActive(s.id);
              }}
              onPointerLeave={() => {
                setActive(null);
              }}
            >
              <Cube color={s.color} dim={dim} />
              <span className="min-w-0 flex-1 truncate">{s.label}</span>
              <span
                className={cn(
                  !dim &&
                    s.positive === true &&
                    (s.amount.amountMinor < 0
                      ? 'text-negative'
                      : 'text-positive'),
                )}
              >
                {formatMoney(s.amount, mode, locale)}
              </span>
              <span
                className={cn('w-[6ch] text-right', !dim && 'text-text-muted')}
              >
                {shareText(s.shareBp)}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="text-text-muted">
        {/* The line may wrap; an amount may not. */}
        {leftLabel}{' '}
        <span className="whitespace-nowrap">
          {formatMoney(left.amount, mode, locale)}
        </span>{' '}
        {ofLabel}{' '}
        <span className="whitespace-nowrap">
          {formatMoney(left.of, mode, locale)}
        </span>
      </p>
    </div>
  );
}
