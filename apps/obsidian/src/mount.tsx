// Mounts the real apps/web React app inside a Shadow DOM root.
import {
  onlineManager,
  QueryClientProvider,
  type QueryClient,
} from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { Platform } from 'obsidian';
import { UNSAFE_PortalProvider } from 'react-aria';
import { enableShadowDOM } from 'allotr:shadow-flag';
import { createRoot } from 'react-dom/client';
import { appCss } from 'virtual:css';
import { ThemeProvider } from '../../../apps/web/src/components/theme-provider.tsx';
import {
  applyPrefs,
  readPref,
} from '../../../apps/web/src/lib/device-prefs.ts';
import {
  EmbedContext,
  type EmbedHost,
} from '../../../apps/web/src/lib/embed.tsx';
import { createQueryClient } from '../../../apps/web/src/lib/query-client.ts';
import { sessionQuery } from '../../../apps/web/src/lib/session.ts';
import { createAppRouter } from '../../../apps/web/src/router.tsx';
import { followWindow } from './follow-window.ts';
import {
  trackBottomInset,
  trackStatusBar,
  type LayoutController,
  type LayoutSnapshot,
} from './layout.ts';
import type { Runtime } from './runtime.ts';

// Must run before any overlay renders.
enableShadowDOM();

// Layout glue around the app: the host fills the leaf, the wrapper carries the
// theme attributes (`:root` in the app CSS is rewritten to `.ar`), and the app
// area is the containing block for the app's `fixed` sheets.
const EMBED_CSS = `
:host { all: initial; display: block; position: relative; width: 100%; height: 100%; overflow: hidden; contain: layout paint; }
.ar { position: relative; box-sizing: border-box; width: 100%; height: 100%; overflow: hidden; display: flex; flex-direction: column; }
/* Mobile: keep the frame above Obsidian's floating navbar (layout.ts sets the inset on the host). */
.ar-mobile { padding-bottom: max(var(--allotr-bottom-inset, 0px), env(safe-area-inset-bottom, 0px)); }
/* Resolves the safe area (bottom) and Obsidian's spacing (top), native bar (left) and keyboard (right) variables to pixels for layout.ts. */
.allotr-probe { position: fixed; left: 0; top: 0; width: 0; height: 0; visibility: hidden; pointer-events: none; padding-top: max(0px, var(--view-bottom-spacing, 0px)); padding-right: max(0px, var(--keyboard-height, 0px)); padding-bottom: env(safe-area-inset-bottom, 0px); padding-left: max(0px, var(--native-toolbar-clearance, 0px)); }
/* Desktop: Obsidian's status bar floats over the bottom-right corner. The app's status line grows to its height and keeps its content to the left of it (layout.ts). */
.ar [data-slot="status"] { height: max(var(--h-status), var(--allotr-statusbar-h, 0px)); padding-right: var(--allotr-statusbar-w, 0px); box-sizing: border-box; }
.ar-app { position: relative; flex: 1 1 0; min-height: 0; overflow: hidden; contain: layout paint; }
.ar-root { position: absolute; inset: 0; overflow: hidden; }
.ar-portals { position: absolute; inset: 0; pointer-events: none; z-index: 1000; }
.ar-portals > * { pointer-events: auto; }
`;

// By property, not `instanceof HTMLElement`: before Obsidian 1.16 that is false
// for the nodes of a pop-out window.
function isEditable(node: EventTarget | undefined): boolean {
  const el = node as Partial<HTMLElement> | undefined;
  return (
    el?.isContentEditable === true ||
    el?.tagName === 'INPUT' ||
    el?.tagName === 'TEXTAREA' ||
    el?.tagName === 'SELECT'
  );
}

export interface Mounted {
  readonly shadow: ShadowRoot;
  readonly host: HTMLElement;
  layout(): LayoutSnapshot;
  unmount(): void;
}

/** Follows Obsidian's light/dark class on the <body> of the window the view is in. */
function obsidianColorScheme(el: HTMLElement) {
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const listener of listeners) listener();
  };
  const dispose = followWindow(el, (doc) => {
    const observer = new MutationObserver(notify);
    observer.observe(doc.body, {
      attributes: true,
      attributeFilter: ['class'],
    });
    notify();
    return () => observer.disconnect();
  });
  return {
    prefersDark: () => el.doc.body.classList.contains('theme-dark'),
    subscribe(onChange: () => void) {
      listeners.add(onChange);
      return () => {
        listeners.delete(onChange);
      };
    },
    dispose,
  };
}

function sharedQueryClient(runtime: Runtime): QueryClient {
  let client = runtime.shared['queryClient'] as QueryClient | undefined;
  if (client === undefined) {
    const created: QueryClient = createQueryClient({
      onUnauthorized: () => created.setQueryData(sessionQuery.queryKey, null),
    });
    client = created;
    runtime.shared['queryClient'] = created;
  }
  return client;
}

export function mountAllotr(container: HTMLElement, runtime: Runtime): Mounted {
  const doc = container.ownerDocument;
  // No network to lose: keep React Query from pausing on `navigator.onLine`.
  onlineManager.setEventListener(() => () => undefined);
  onlineManager.setOnline(true);

  const host = doc.createElement('div');
  host.className = 'allotr-host';
  container.appendChild(host);
  const shadow = host.attachShadow({ mode: 'open' });

  const style = doc.createElement('style');
  style.textContent = appCss + EMBED_CSS;
  const wrapper = doc.createElement('div');
  wrapper.className = Platform.isMobile ? 'ar ar-mobile' : 'ar';
  const appArea = doc.createElement('div');
  appArea.className = 'ar-app';
  const rootEl = doc.createElement('div');
  rootEl.className = 'ar-root';
  rootEl.id = 'root';
  const portals = doc.createElement('div');
  portals.className = 'ar-portals';
  appArea.append(rootEl, portals);
  wrapper.append(appArea);
  shadow.append(style, wrapper);

  // The pre-paint work theme-init.js does on a normal page.
  const scheme = obsidianColorScheme(host);
  wrapper.dataset['theme'] = scheme.prefersDark() ? 'dark' : 'light';
  applyPrefs(
    { documentElement: wrapper },
    {
      motion: readPref('motion'),
      density: readPref('density'),
      hints: readPref('hints'),
    },
  );

  const embed: EmbedHost = {
    themeTarget: {
      documentElement: wrapper,
      querySelectorAll: () => [] as unknown as NodeListOf<Element>,
    },
    colorScheme: scheme,
    root: shadow,
    keyTarget: wrapper,
  };

  // Keys typed in the view must not reach Obsidian's hotkeys. The app has
  // already handled the event (React listens inside the shadow root), so
  // stopping it here only hides it from the page. Editable targets keep
  // every key; elsewhere only modified keys (Ctrl/Cmd+P and friends) pass.
  const keyGuard = (event: KeyboardEvent) => {
    const origin = event.composedPath()[0];
    if (isEditable(origin) || !(event.ctrlKey || event.metaKey || event.altKey))
      event.stopPropagation();
  };
  const keyEvents = ['keydown', 'keyup', 'keypress'] as const;
  for (const name of keyEvents) host.addEventListener(name, keyGuard);

  // react-aria bug in shadow roots (3.52): when a menu opens inside a dialog,
  // the dialog's still-running shadow-root observer hides the new popover or
  // phone sheet (inert), because only the light-DOM observer is swapped out
  // by the newer overlay. Marking an overlay's wrapper as a "top layer"
  // element makes react-aria keep it visible. Created before any overlay, so it runs first.
  const topLayer = new MutationObserver((records) => {
    for (const record of records)
      for (const node of record.addedNodes)
        if (node.nodeName === 'DIV')
          (node as Element).setAttribute('data-react-aria-top-layer', '');
  });
  topLayer.observe(portals, { childList: true });

  // Both measure against one document and window: start again after a move.
  let layout: LayoutController;
  const stopLayout = followWindow(host, () => {
    layout = trackBottomInset(host);
    const stopStatusBar = trackStatusBar(host);
    const current = layout;
    return () => {
      current.dispose();
      stopStatusBar();
    };
  });

  const queryClient = sharedQueryClient(runtime);
  const router = createAppRouter(
    queryClient,
    createMemoryHistory({ initialEntries: ['/'] }),
  );
  const root = createRoot(rootEl);
  root.render(
    <EmbedContext value={embed}>
      <UNSAFE_PortalProvider getContainer={() => portals}>
        <QueryClientProvider client={queryClient}>
          <ThemeProvider>
            <RouterProvider router={router} />
          </ThemeProvider>
        </QueryClientProvider>
      </UNSAFE_PortalProvider>
    </EmbedContext>,
  );

  return {
    shadow,
    host,
    layout: () => layout.snapshot(),
    unmount() {
      stopLayout();
      scheme.dispose();
      root.unmount();
      topLayer.disconnect();
      for (const name of keyEvents) host.removeEventListener(name, keyGuard);
      host.remove();
    },
  };
}
