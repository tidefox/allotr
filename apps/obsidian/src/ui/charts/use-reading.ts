import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
} from 'react';

/** The place a key moves to among `count`; null for a key that does nothing. */
export function readingAfter(
  key: string,
  at: number | null,
  count: number,
  start: number,
): number | null {
  const last = count - 1;
  if (last < 0) return null;
  const from = at ?? start;
  switch (key) {
    case 'ArrowLeft':
      return Math.max(0, at === null ? from : from - 1);
    case 'ArrowRight':
      return Math.min(last, at === null ? from : from + 1);
    case 'Home':
      return 0;
    case 'End':
      return last;
    default:
      return null;
  }
}

type Reading<T extends HTMLElement> = Readonly<{
  /** Which value is being read, or null. */
  at: number | null;
  /** For the plot itself, which takes the focus. */
  props: Readonly<{
    ref: RefObject<T | null>;
    tabIndex: number;
    onKeyDown: (event: KeyboardEvent) => void;
    onPointerMove: (event: PointerEvent<T>) => void;
    onPointerDown: (event: PointerEvent<T>) => void;
    onPointerLeave: (event: PointerEvent) => void;
    onBlur: () => void;
  }>;
}>;

/**
 * Reading one value of a chart: under the pointer, with a tap (another tap,
 * there or elsewhere, ends it), or with the arrow keys once the plot has the
 * focus; Escape ends it.
 */
export function useReading<T extends HTMLElement>({
  count,
  start,
  locate,
}: {
  count: number;
  /** Where the arrow keys begin: today, or the last value. */
  start: number;
  /** The value nearest to a point `x` px into the plot, `width` px wide. */
  locate: (x: number, width: number) => number | null;
}): Reading<T> {
  const ref = useRef<T>(null);
  const [state, setAt] = useState<number | null>(null);
  // The data can get shorter under a reading.
  const at = state !== null && state < count ? state : null;
  const under = (event: PointerEvent<T>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return box.width === 0 ? null : locate(event.clientX - box.left, box.width);
  };
  useEffect(() => {
    const el = ref.current;
    if (at === null || el === null) return;
    const doc = el.ownerDocument;
    const elsewhere = (event: Event) => {
      if (!event.composedPath().includes(el)) setAt(null);
    };
    doc.addEventListener('pointerdown', elsewhere, true);
    return () => {
      doc.removeEventListener('pointerdown', elsewhere, true);
    };
  }, [at]);
  return {
    at,
    props: {
      ref,
      tabIndex: 0,
      onKeyDown: (event) => {
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        if (event.key === 'Escape' && at !== null) {
          event.stopPropagation();
          setAt(null);
          return;
        }
        const next = readingAfter(event.key, at, count, start);
        if (next === null) return;
        event.preventDefault();
        setAt(next);
      },
      onPointerMove: (event) => {
        if (event.pointerType === 'mouse') setAt(under(event));
      },
      onPointerDown: (event) => {
        const next = under(event);
        setAt(event.pointerType !== 'mouse' && next === at ? null : next);
      },
      // A finger leaves when it lifts; what it tapped stays readable.
      onPointerLeave: (event) => {
        if (event.pointerType === 'mouse') setAt(null);
      },
      onBlur: () => {
        setAt(null);
      },
    },
  };
}
