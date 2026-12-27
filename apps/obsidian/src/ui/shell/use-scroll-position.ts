import { useRouter } from '@tanstack/react-router';
import { useEffect, type RefObject } from 'react';

/**
 * A new screen or sub-tab starts at the top. The content pane outlives the
 * screens in it, so it would keep one screen's position for the next. A change
 * within a screen (a filter, the entry selected) keeps the place. `pane` holds
 * the scrolling element.
 */
export function useScrollPosition(pane: RefObject<HTMLElement | null>): void {
  const router = useRouter();
  useEffect(
    () =>
      router.subscribe('onRendered', ({ pathChanged }) => {
        const scroller = pane.current?.querySelector('.scroll');
        if (pathChanged && scroller) scroller.scrollTop = 0;
      }),
    [router, pane],
  );
}
