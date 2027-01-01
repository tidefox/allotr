import type { ComponentProps, ReactNode } from 'react';
import { useEffect, useId, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { ButtonKindContext } from './button-kind.ts';
import { OverlayScrollbar } from './overlay-scrollbar.tsx';
import { FrameWidthContext, useFrameWidth } from './use-frame-width.ts';

// Panes on the cube grid (docs/ui.md §4). A pane is `canvas`; Grid, Stack and
// Split leave half a cube of `chrome` between their children, so a pane draws
// no border of its own. What is not covered by a pane is `chrome` too.

/** A pane of controls over a screen's panes: a period, layers, filter chips. */
export function Toolbar({
  className,
  children,
  ...props
}: ComponentProps<'div'>) {
  return (
    <div
      {...props}
      className={cn(
        'flex flex-wrap items-center gap-x-3 gap-y-1 bg-canvas px-pad py-1 text-text-muted',
        className,
      )}
    >
      {children}
    </div>
  );
}

/** The app frame: the container the responsive variants query. */
export function Frame({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(() =>
    typeof window === 'undefined' ? 1024 : window.innerWidth,
  );
  useEffect(() => {
    const el = ref.current;
    if (el === null) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry !== undefined) setWidth(entry.contentRect.width);
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, []);
  return (
    <FrameWidthContext value={width}>
      <div ref={ref} className={cn('frame bg-chrome text-text', className)}>
        <div className="scale">{children}</div>
      </div>
    </FrameWidthContext>
  );
}

/**
 * A grid of tiles: 1 column below 720, 2 from 720, 3 from 1100, 4 from 1500.
 * A pinned `2` is one column below 720 and two from there.
 */
export function Grid({
  columns = 'auto',
  className,
  children,
}: {
  /** `auto` follows the frame; a number pins it (the 0029 setting, later). */
  columns?: 'auto' | 1 | 2 | 3 | 4;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        'grid grid-flow-dense auto-rows-auto gap-1',
        columns === 'auto' &&
          'grid-cols-1 cols2:grid-cols-2 cols3:grid-cols-3 cols4:grid-cols-4',
        columns === 1 && 'grid-cols-1',
        columns === 2 && 'grid-cols-1 cols2:grid-cols-2',
        columns === 3 && 'grid-cols-3',
        columns === 4 && 'grid-cols-4',
        className,
      )}
    >
      {children}
    </div>
  );
}

/** A vertical stack of tiles; the last child grows. */
export function Stack({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn('flex flex-col gap-1 [&>:last-child]:flex-1', className)}
    >
      {children}
    </div>
  );
}

/**
 * A list and its detail side by side from 1000 px; the list alone below.
 * `even` (the locked design's `split even`) shares the width 1.6 : 1 and
 * keeps both, one above the other, below 1000 px.
 *
 * `fill` makes the pair fill the height its parent gives it from 1000 px
 * (the parent needs a definite height, as the app's content region has),
 * so the tiles inside scroll their own bodies (`Tile` `scroll`) and the
 * page does not. Below 1000 px nothing changes: the list flows with the page.
 */
export function Split({
  list,
  detail,
  even = false,
  fill = false,
  className,
}: {
  list: ReactNode;
  detail: ReactNode;
  even?: boolean;
  fill?: boolean;
  className?: string;
}) {
  const pane = cn('min-w-0', fill && 'wide:flex wide:min-h-0 wide:flex-col');
  return (
    <div
      className={cn(
        'grid grid-cols-1 gap-1',
        even
          ? 'wide:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]'
          : 'wide:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]',
        fill && 'wide:h-full wide:min-h-0 wide:grid-rows-[minmax(0,1fr)]',
        className,
      )}
    >
      <div className={pane}>{list}</div>
      <div className={cn(!even && 'narrow:hidden', pane)}>{detail}</div>
    </div>
  );
}

export type TileSpan = 1 | 2 | 3 | 'full';

/** The grid placement classes for a tile's span and rows. */
export function tileSpanClass(span: TileSpan = 1, rows: 1 | 2 = 1): string {
  return cn(
    span === 2 && 'cols2:col-span-2',
    span === 3 && 'col-span-full cols4:col-span-3',
    span === 'full' && 'col-span-full',
    rows === 2 && 'cols2:row-span-2',
  );
}

export type TileProps = {
  title: string;
  /** The title is a name the user gave, so it takes the text face. */
  named?: boolean | undefined;
  subtitle?: string | undefined;
  /** Controls on the right of the title bar; a `Button` there is `bare`. */
  actions?: ReactNode;
  /** The screen's active pane: a half-cube `primary` edge down its left. */
  primary?: boolean;
  /**
   * Columns the tile spans in a Grid. `3` is the full width up to three
   * columns and three of the four from 1500 px (`w3`).
   */
  span?: TileSpan;
  /** Rows the tile spans from two columns (`h2`). */
  rows?: 1 | 2;
  className?: string;
  /**
   * The body's own layout. It is padded to line up with the title; a list
   * whose rows run to the pane's edges takes `px-0`.
   */
  bodyClassName?: string;
  /** Only the title bar shows; the body is not rendered. */
  folded?: boolean;
  /**
   * From 1000 px the body scrolls inside the tile, in an `OverlayScrollbar`
   * with this accessible name, and the title bar stays put. The tile then
   * needs a height from its parent (`Split` `fill`). Below 1000 px the body
   * flows and the page scrolls.
   */
  scroll?: string;
  /** With `scroll`: what the lower edge says while there is more below. */
  more?: string;
  children?: ReactNode;
};

/** A pane: a title line, then its content, all on `canvas`. */
export function Tile({
  title,
  named,
  subtitle,
  actions,
  primary = false,
  span = 1,
  rows = 1,
  className,
  bodyClassName,
  folded = false,
  scroll,
  more,
  children,
}: TileProps) {
  const id = useId();
  const width = useFrameWidth();
  const scrolls = scroll !== undefined && width >= 1000;
  const body = (
    <div className={cn('flex-1 px-pad pb-2', bodyClassName)}>{children}</div>
  );
  return (
    <section
      aria-labelledby={id}
      className={cn(
        'flex min-w-0 flex-col bg-canvas',
        primary && 'edge',
        scrolls && 'min-h-0',
        tileSpanClass(span, rows),
        className,
      )}
    >
      <TitleBar
        id={id}
        title={title}
        named={named}
        subtitle={subtitle}
        actions={actions}
      />
      {folded ? null : scrolls ? (
        <OverlayScrollbar label={scroll} more={more} className="flex-1">
          {/* min-h-full lets a body that `grow`s fill a short pane. */}
          <div className="flex min-h-full flex-col">{body}</div>
        </OverlayScrollbar>
      ) : (
        body
      )}
    </section>
  );
}

/**
 * The tile title line, four cubes tall: the title and a muted subtitle on one
 * truncated line, actions on the right.
 */
export function TitleBar({
  id,
  title,
  named,
  subtitle,
  actions,
}: Pick<TileProps, 'title' | 'named' | 'subtitle' | 'actions'> & {
  id?: string;
}) {
  return (
    <header className="tight flex h-bar min-w-0 shrink-0 items-center justify-between gap-2 overflow-hidden pr-2 pl-pad">
      <div className="min-w-0 truncate">
        <h2 id={id} className={cn('inline font-semibold', named && 'font-ui')}>
          {title}
        </h2>
        {subtitle === undefined ? null : (
          <span className="text-text-muted"> {subtitle}</span>
        )}
      </div>
      {actions === undefined ? null : (
        <div className="flex shrink-0 items-center gap-1">
          <ButtonKindContext value="bare">{actions}</ButtonKindContext>
        </div>
      )}
    </header>
  );
}

/** A muted label over a group inside a pane, one line tall. */
export function SectionTitle({ children }: { children: ReactNode }) {
  return <h3 className="mt-2 truncate text-text-muted">{children}</h3>;
}
