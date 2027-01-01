// What a view shows until the app has drawn: the app's frame in outline, and
// what went wrong if it cannot start. Plain DOM and Obsidian's own colour
// variables, because nothing else is loaded yet (it is part of the shell that
// every launch pays for). It lies over the view, so the app takes its place
// underneath without moving. Nothing in it moves.
import { PROBE_CSS, trackBottomInset } from './layout.ts';

/** The longest the screen stays over a mounted app that draws nothing. */
const DRAWN_WITHIN_MS = 10_000;
/** A hidden window paints no frame; this is the longest a paint is waited for. */
const PAINT_WITHIN_MS = 100;

// The frame's measures and breakpoints: docs/ui.md §2.4 and §3. On a phone the
// summary has its row of up to four pools.
const CSS = `
.view-content.allotr-view-content { position: relative; padding: 0 !important; overflow: hidden !important; height: 100% !important; }
.allotr-loading { position: absolute; inset: 0; z-index: 1; box-sizing: border-box; overflow: hidden; container-type: inline-size; background: var(--background-primary, Canvas); color: var(--text-normal, CanvasText); padding-bottom: max(var(--allotr-bottom-inset, 0px), env(safe-area-inset-bottom, 0px)); }
.allotr-loading * { box-sizing: border-box; }
.allotr-loading-body { height: 100%; }
.allotr-loading-label { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.allotr-frame { display: grid; height: 100%; gap: 4px; grid-template: "summary" 148px "strip" 40px "main" minmax(0, 1fr) "command" 40px "nav" 48px / minmax(0, 1fr); }
.allotr-frame > div { min-width: 0; min-height: 0; background: var(--background-secondary, transparent); border: 1px solid var(--background-modifier-border, GrayText); }
.allotr-frame > .allotr-main { display: grid; gap: 4px; grid-auto-rows: 160px; align-content: start; overflow: hidden; background: none; border: 0; }
.allotr-main > div { background: var(--background-secondary, transparent); border: 1px solid var(--background-modifier-border, GrayText); }
.allotr-main > div::before { content: ""; display: block; width: 30%; height: 10px; margin: 12px; background: var(--background-modifier-border, GrayText); }
.allotr-frame > .allotr-status { display: none; }
@container (min-width: 600px) {
  .allotr-frame { grid-template: "nav summary" 88px "nav strip" 32px "nav main" minmax(0, 1fr) "nav command" 40px "status status" 24px / 56px minmax(0, 1fr); }
  .allotr-frame > .allotr-status { display: block; }
}
@container (min-width: 720px) { .allotr-main { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@container (min-width: 1000px) { .allotr-frame { grid-template-columns: 216px minmax(0, 1fr); } }
@container (min-width: 1100px) { .allotr-main { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
.allotr-start-error { height: 100%; overflow: auto; padding: 16px; user-select: text; }
.allotr-start-error pre { white-space: pre-wrap; overflow-wrap: anywhere; color: var(--text-muted, GrayText); }
${PROBE_CSS}
`;

export class LoadingScreen {
  private readonly root: HTMLElement;
  private readonly body: HTMLElement;
  private readonly stopLayout: () => void;

  constructor(parent: HTMLElement) {
    this.root = parent.createDiv({ cls: 'allotr-loading' });
    // The plugin ships no styles.css, so, as in head-styles.ts, its CSS is
    // added by hand; this goes with the screen.
    const { doc } = this.root;
    const style = doc.createElement('style');
    style.textContent = CSS;
    this.root.append(style);
    this.body = this.root.createDiv({ cls: 'allotr-loading-body' });
    this.wait();
    // The same room for Obsidian's navbar as the app leaves (layout.ts).
    const layout = trackBottomInset(this.root);
    this.stopLayout = () => layout.dispose();
  }

  /** The outline of the app: also what "Try again" goes back to. */
  wait(): void {
    this.root.setAttribute('role', 'status');
    this.root.setAttribute('aria-busy', 'true');
    this.body.replaceChildren();
    this.body.createDiv({
      cls: 'allotr-loading-label',
      text: 'Allotr is loading',
    });
    const frame = this.body.createDiv({ cls: 'allotr-frame' });
    frame.setAttribute('aria-hidden', 'true');
    for (const area of [
      'summary',
      'strip',
      'main',
      'command',
      'nav',
      'status',
    ]) {
      const part = frame.createDiv({ cls: `allotr-${area}` });
      part.style.setProperty('grid-area', area);
      if (area === 'main')
        for (let tile = 0; tile < 6; tile++) part.createDiv();
    }
  }

  fail(error: unknown, retry: () => void): void {
    this.root.setAttribute('role', 'alert');
    this.root.setAttribute('aria-busy', 'false');
    this.body.replaceChildren();
    const box = this.body.createDiv({ cls: 'allotr-start-error' });
    box.createEl('h3', { text: 'Allotr could not start' });
    box.createEl('p', {
      text: 'Press “Try again”. If it keeps failing, restart Obsidian. Your backups stay in the vault’s Allotr folder.',
    });
    box.createEl('pre', { text: String(error) });
    const again = box.createEl('button', { cls: 'mod-cta', text: 'Try again' });
    again.addEventListener('click', () => {
      this.wait();
      retry();
    });
  }

  remove(): void {
    this.stopLayout();
    this.root.remove();
  }
}

/** Resolves once the browser has had the chance to paint what is in the page now. */
export function painted(el: HTMLElement): Promise<void> {
  const { win } = el;
  return new Promise((resolve) => {
    const done = () => {
      win.clearTimeout(fallback);
      resolve();
    };
    const fallback = win.setTimeout(done, PAINT_WITHIN_MS);
    win.requestAnimationFrame(() => win.setTimeout(done, 0));
  });
}

/**
 * Resolves once the mounted app shows its first figures and they have been
 * painted. Its frame comes a moment earlier, with the summary still a
 * placeholder of another height.
 */
export async function drawn(shadow: ShadowRoot): Promise<void> {
  const host = shadow.host as HTMLElement;
  const root = shadow.getElementById('root');
  const ready = () =>
    root === null ||
    (root.childElementCount > 0 &&
      root.querySelector('[data-slot="summary"] [aria-busy="true"]') === null);
  if (root !== null && !ready()) {
    const { win } = host;
    await new Promise<void>((resolve) => {
      const done = () => {
        observer.disconnect();
        win.clearTimeout(fallback);
        resolve();
      };
      const observer = new MutationObserver(() => {
        if (ready()) done();
      });
      observer.observe(root, { childList: true, subtree: true });
      const fallback = win.setTimeout(done, DRAWN_WITHIN_MS);
    });
  }
  await painted(host);
}
