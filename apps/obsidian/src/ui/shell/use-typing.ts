import { useEffect, useState, type FocusEvent } from 'react';

/** Longer than a tap takes, so that what it is on does not move under it. */
const SETTLE_MS = 300;

const isField = (el: Element) =>
  el.matches('textarea, input:not([type="radio"], [type="checkbox"])');

/**
 * Whether a text field of the frame has the focus: on a phone the keyboard is
 * up then, and the tab bar gives its room away. It ends a moment after the
 * field loses the focus, because a tap on something else takes it first.
 */
export function useTyping() {
  const [focused, setFocused] = useState(false);
  const [typing, setTyping] = useState(false);
  if (focused && !typing) setTyping(true);
  useEffect(() => {
    if (focused || !typing) return;
    const timer = setTimeout(() => {
      setTyping(false);
    }, SETTLE_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [focused, typing]);
  return {
    typing,
    // React passes on what happens in sheets too, which are not in the frame.
    onFocus: (event: FocusEvent<HTMLElement>) => {
      if (event.currentTarget.contains(event.target))
        setFocused(isField(event.target));
    },
    onBlur: () => {
      setFocused(false);
    },
  };
}
