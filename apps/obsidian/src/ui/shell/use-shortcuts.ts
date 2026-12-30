import { useLocation, useNavigate } from '@tanstack/react-router';
import { useEffect } from 'react';
import { useEmbed } from '@/lib/embed.tsx';
import { readShortcutsEnabled, shortcutAction } from '@/lib/shortcuts';
import { navItems, settingsItem, subTabs } from '../nav-items.ts';
import { focusCommandLine, openNewForm, openPalette } from './command/store.ts';
import { requestFilterMenu } from './filter-menu.ts';
import { screenOf, subTabPath, tabPathOf } from './title-strip.tsx';

function storage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

// Structural checks, not `instanceof`: in a pop-out window the host runs this
// code against another window's DOM classes (Obsidian before 1.16).
export function isKeyboardEvent(event: Event): event is KeyboardEvent {
  return 'key' in event && typeof event.key === 'string';
}

export function isHtmlElement(
  target: EventTarget | null,
): target is HTMLElement {
  return (
    target !== null &&
    'namespaceURI' in target &&
    target.namespaceURI === 'http://www.w3.org/1999/xhtml' &&
    'closest' in target
  );
}

export function isHtmlInput(el: HTMLElement): el is HTMLInputElement {
  return el.localName === 'input';
}

/** Where `step` sub-tabs from the current path leads, clamped; null if none. */
export function adjacentSubTab(pathname: string, step: -1 | 1): string | null {
  const screen = screenOf(pathname);
  if (!(screen in subTabs)) return null;
  const key = screen as keyof typeof subTabs;
  const tabs: readonly string[] = subTabs[key];
  const current = tabs.findIndex(
    (sub) => subTabPath(key, sub) === tabPathOf(pathname),
  );
  const from = current === -1 ? 0 : current;
  const next = Math.min(tabs.length - 1, Math.max(0, from + step));
  const sub = tabs[next];
  return sub === undefined || next === from ? null : subTabPath(key, sub);
}

/** The app-level keyboard map (docs/ui.md §5). Mounted once, in the shell. */
export function useShortcuts() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  // Embedded: listen on the view's own element, so keys pressed elsewhere in
  // the host page (and retargeted events from a shadow root) are not ours.
  const keyTarget = useEmbed().keyTarget;
  useEffect(() => {
    const listenOn = keyTarget ?? window;
    const onKeyDown = (event: Event) => {
      if (!isKeyboardEvent(event)) return;
      const target = isHtmlElement(event.target) ? event.target : null;
      // A panel that is sliding out still has the focus, but the key is
      // already meant for the app.
      const el = target?.closest('[data-exiting]') == null ? target : null;
      const action = shortcutAction(
        {
          key: event.key,
          ctrlKey: event.ctrlKey,
          metaKey: event.metaKey,
          altKey: event.altKey,
          repeat: event.repeat,
          isComposing: event.isComposing,
          target:
            el === null
              ? null
              : {
                  tagName: el.tagName,
                  isContentEditable: el.isContentEditable,
                  inOverlay:
                    el.closest(
                      '[role="dialog"],[role="menu"],[role="listbox"]',
                    ) !== null,
                },
        },
        readShortcutsEnabled(storage()),
      );
      if (action === null) return;
      switch (action.type) {
        case 'destination': {
          event.preventDefault();
          void navigate({ to: navItems[action.index].to });
          return;
        }
        case 'sub-tab': {
          const to = adjacentSubTab(pathname, action.step);
          if (to === null) return;
          event.preventDefault();
          void navigate({ href: to });
          return;
        }
        case 'log':
          event.preventDefault();
          openNewForm('expense');
          return;
        case 'palette':
          event.preventDefault();
          openPalette();
          return;
        case 'command-line':
          event.preventDefault();
          focusCommandLine();
          return;
        case 'settings':
          event.preventDefault();
          void navigate({ to: settingsItem.to });
          return;
        case 'filter':
          if (screenOf(pathname) !== 'transactions') return;
          event.preventDefault();
          requestFilterMenu();
          return;
        case 'escape':
          // Overlays close themselves; this only leaves the command line. The
          // focus stays on its section, inside the app, so the keys go on.
          if (el !== null && isHtmlInput(el))
            el.closest<HTMLElement>('[data-slot="command"]')?.focus();
          return;
      }
    };
    listenOn.addEventListener('keydown', onKeyDown);
    return () => {
      listenOn.removeEventListener('keydown', onKeyDown);
    };
  }, [navigate, pathname, keyTarget]);
}
