import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { IconArrowDownSLine } from '@/generated/icons';
import { cn } from '@/lib/utils';
import {
  dragTo,
  overflows,
  thumbCubes,
  type Thumb,
} from './overlay-scrollbar-math.ts';
import { cubeSize } from './use-cubes.ts';

type Metrics = Readonly<{
  viewport: number;
  content: number;
  top: number;
  cube: number;
}>;

/** How long the bar stays after the pane stops moving. */
const MOVING_MS = 900;

/**
 * The bar of a scrolling element (docs/ui.md §3): a see-through column of
 * cubes over its right edge, drawn only when there is more to see and shown
 * while the element moves or has the mouse over it. It moves
 * in whole cubes, can be dragged, and a click on the track scrolls a page.
 * Its parent must be positioned and as tall as the element. Most panes want
 * `OverlayScrollbar`, which brings both; a menu, which has to scroll itself,
 * takes this one.
 */
export function ScrollCubes({
  // Named as a ref, so the hook rules know that `current` may change.
  of: scrollerRef,
  more,
}: {
  of: RefObject<HTMLElement | null>;
  /** What a line over the lower edge says until the end is in view. */
  more?: string | undefined;
}) {
  const drag = useRef<{ y: number; top: number; thumb: Thumb } | null>(null);
  const [{ viewport, content, top, cube }, setMetrics] = useState<Metrics>({
    viewport: 0,
    content: 0,
    top: 0,
    cube: 8,
  });
  const [dragging, setDragging] = useState(false);
  const [moving, setMoving] = useState(false);

  const measure = useCallback(() => {
    const el = scrollerRef.current;
    if (el === null) return;
    setMetrics({
      viewport: el.clientHeight,
      content: el.scrollHeight,
      top: el.scrollTop,
      cube: cubeSize(el),
    });
  }, [scrollerRef]);

  useEffect(() => {
    const el = scrollerRef.current;
    if (el === null) return;
    let timer = 0;
    const onScroll = () => {
      measure();
      setMoving(true);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        setMoving(false);
      }, MOVING_MS);
    };
    const sizes = new ResizeObserver(measure);
    const watch = () => {
      sizes.disconnect();
      sizes.observe(el);
      for (const child of el.children) sizes.observe(child);
      measure();
    };
    watch();
    // A screen or a menu item that arrives later changes the height too.
    const children = new MutationObserver(watch);
    children.observe(el, { childList: true });
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.clearTimeout(timer);
      sizes.disconnect();
      children.disconnect();
      el.removeEventListener('scroll', onScroll);
    };
  }, [scrollerRef, measure]);

  if (!overflows(viewport, content)) return null;
  const thumb = thumbCubes(viewport, content, top, cube);

  const onThumbDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { y: event.clientY, top, thumb };
    setDragging(true);
  };
  const onThumbMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const el = scrollerRef.current;
    if (drag.current === null || el === null) return;
    const { y, top: from, thumb: held } = drag.current;
    const moved = event.clientY - y;
    el.scrollTop = dragTo(viewport, content, held, cube, from, moved);
  };
  const onThumbUp = () => {
    drag.current = null;
    setDragging(false);
  };
  // Clicking the track scrolls a page towards the click.
  const onTrackDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const el = scrollerRef.current;
    if (el === null || event.target !== event.currentTarget) return;
    event.preventDefault();
    const y = event.clientY - event.currentTarget.getBoundingClientRect().top;
    el.scrollBy({ top: y < thumb.offset * cube ? -viewport : viewport });
  };

  const bar = (
    <div
      aria-hidden="true"
      data-moving={moving || dragging || undefined}
      onPointerDown={onTrackDown}
      className="cube-bar"
    >
      <div
        data-dragging={dragging || undefined}
        onPointerDown={onThumbDown}
        onPointerMove={onThumbMove}
        onPointerUp={onThumbUp}
        onPointerCancel={onThumbUp}
        style={{
          top: `calc(var(--u) * ${String(thumb.offset)})`,
          height: `calc(var(--u) * ${String(thumb.size)})`,
        }}
      />
    </div>
  );
  if (more === undefined || top + viewport >= content - 1) return bar;
  return (
    <>
      {bar}
      {/* For the eye and the mouse; the keys scroll the pane itself. */}
      <button
        type="button"
        aria-hidden="true"
        tabIndex={-1}
        onClick={() => {
          scrollerRef.current?.scrollBy({ top: viewport - 6 * cube });
        }}
        className="absolute inset-x-0 bottom-0 flex h-6 items-center justify-center gap-2 bg-raised text-text-muted hover:bg-card hover:text-text"
      >
        <IconArrowDownSLine className="size-4" />
        {more}
      </button>
    </>
  );
}

/**
 * A scroll area with the native bar hidden and `ScrollCubes` over the right
 * edge. The bar takes no width, so content never reflows. The scroll element
 * stays focusable so the keyboard scrolls it.
 */
export function OverlayScrollbar({
  label,
  more,
  className,
  children,
}: {
  /** Accessible name of the scrollable region. */
  label: string;
  /** A line over the lower edge while there is more below, for a pane that
   * does not look like it scrolls. */
  more?: string | undefined;
  className?: string;
  children: ReactNode;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  return (
    <div className={cn('relative flex min-h-0 flex-col', className)}>
      <div
        ref={scroller}
        role="region"
        aria-label={label}
        tabIndex={0}
        className="scroll min-h-0 flex-1"
      >
        {children}
      </div>
      <ScrollCubes of={scroller} more={more} />
    </div>
  );
}
