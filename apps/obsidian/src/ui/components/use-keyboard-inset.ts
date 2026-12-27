import { useLayoutEffect, useState } from 'react';

/**
 * How much of the bottom of `el` the on-screen keyboard covers, in CSS px.
 * Some hosts resize the page for the keyboard, and then it covers nothing;
 * others only shrink the visual viewport and leave the page behind it.
 */
export function useKeyboardInset(el: HTMLElement | null): number {
  const [inset, setInset] = useState(0);
  useLayoutEffect(() => {
    // The element's own window: a pop-out has another one.
    const visible = el?.ownerDocument.defaultView?.visualViewport;
    if (el === null || visible == null) return;
    const read = () => {
      // Zoomed in, the visual viewport is small without any keyboard.
      const covered =
        visible.scale > 1
          ? 0
          : el.getBoundingClientRect().bottom -
            (visible.offsetTop + visible.height);
      setInset(Math.max(0, Math.round(covered)));
    };
    read();
    visible.addEventListener('resize', read);
    visible.addEventListener('scroll', read);
    return () => {
      visible.removeEventListener('resize', read);
      visible.removeEventListener('scroll', read);
    };
  }, [el]);
  return inset;
}
