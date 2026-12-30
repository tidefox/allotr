import { useEffect, useRef } from 'react';
import { useEmbed } from '@/lib/embed.tsx';
import { readShortcutsEnabled } from '@/lib/shortcuts';
import { isHtmlElement, isKeyboardEvent } from '@/shell/use-shortcuts';

/** Whether a key pressed there is text, or belongs to an open overlay. */
function takesKeys(target: EventTarget | null): boolean {
  if (!isHtmlElement(target)) return false;
  return (
    target.isContentEditable ||
    target.closest(
      'input,textarea,select,[role="dialog"],[role="menu"],[role="listbox"]',
    ) !== null
  );
}

/**
 * Single keys that act on the open entry (docs/ui.md §5 "Keyboard map").
 * They follow the shortcut setting, and do nothing while typing, with a
 * modifier or in an overlay.
 */
export function useEntryKeys(actions: Readonly<Record<string, () => void>>) {
  const keyTarget = useEmbed().keyTarget;
  const latest = useRef(actions);
  useEffect(() => {
    latest.current = actions;
  });
  useEffect(() => {
    const listenOn = keyTarget ?? window;
    const onKeyDown = (event: Event) => {
      if (!isKeyboardEvent(event) || event.defaultPrevented) return;
      if (event.repeat || event.isComposing) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (takesKeys(event.target)) return;
      const act = latest.current[event.key];
      if (act === undefined || !readShortcutsEnabled(window.localStorage))
        return;
      event.preventDefault();
      act();
    };
    listenOn.addEventListener('keydown', onKeyDown);
    return () => {
      listenOn.removeEventListener('keydown', onKeyDown);
    };
  }, [keyTarget]);
}
