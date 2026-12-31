import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { SectionTitle } from './layout.tsx';

// What a detail pane says about one thing (docs/ui.md §4 "Facts"): a well of
// keys and values from edge to edge, and the heads of the lists below it.

/** A well of `Fact`s across the pane, one line each. */
export function Facts({ children }: { children: ReactNode }) {
  return (
    <dl className="-mx-pad my-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 bg-raised px-pad py-1">
      {children}
    </dl>
  );
}

/**
 * A muted key and its value on the right. A value too long for the line wraps:
 * the detail is where a cut name can be read in full.
 */
export function Fact({
  label,
  muted = false,
  figure = false,
  named = false,
  children,
}: {
  /** Empty for another value of the key above. */
  label: string;
  muted?: boolean;
  /** The value is a date or a number, so it keeps the mono face. */
  figure?: boolean;
  /** The key is a name the user gave. */
  named?: boolean;
  children: ReactNode;
}) {
  return (
    <>
      <dt className={cn('text-text-muted', named && 'font-ui')}>{label}</dt>
      <dd
        className={cn(
          'min-w-0 text-right wrap-anywhere',
          !figure && 'font-ui',
          muted && 'text-text-muted',
        )}
      >
        {children}
      </dd>
    </>
  );
}

/** A section's muted title, with a link or button flush right. */
export function SectionHead({
  title,
  children,
  className,
}: {
  title: string;
  /** A `bare` control; its label ends where the amounts below it end. */
  children?: ReactNode;
  /** `-mx-pad` where the pane's body is already padded. */
  className?: string;
}) {
  return (
    <div
      className={cn(
        'tight mt-2 flex min-h-6 items-center justify-between gap-2 px-pad [&>h3]:mt-0',
        className,
      )}
    >
      <SectionTitle>{title}</SectionTitle>
      {children === undefined ? null : (
        <div className="-mr-2 flex shrink-0">{children}</div>
      )}
    </div>
  );
}
