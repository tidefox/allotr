import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { chromium, webkit } from 'playwright';

export const ORIGIN = 'https://harness.test';
const here = import.meta.dirname;
export const buildDir = resolve(
  here,
  '../../../docs/drafts/obsidian/build/allotr',
);
export const shotDir = resolve(
  here,
  '../../../docs/drafts/obsidian/build/screenshots',
);
export const engines = { chromium, webkit };

/**
 * `Date` stands still at `now`, and timers keep running. Not Playwright's
 * clock: it also replaces the timers, and an exception in one of those is
 * logged instead of thrown, so it would not count as a page error.
 */
function stopDate(now) {
  window.Date = new Proxy(Date, {
    construct: (target, args, newTarget) =>
      Reflect.construct(target, args.length === 0 ? [now] : args, newTarget),
    apply: (target) => new target(now).toString(),
    get: (target, key) =>
      key === 'now' ? () => now : Reflect.get(target, key),
  });
}

/**
 * Waits until nothing is sliding in. Motion is in hard steps, so something on
 * its way holds still for a frame or two, which Playwright takes for stable:
 * a tap then lands where it was.
 */
export function still(page) {
  return page.waitForFunction(() =>
    document
      .querySelector('.allotr-host')
      .shadowRoot.getAnimations()
      .every(
        (animation) =>
          animation.playState !== 'running' ||
          animation.effect.getComputedTiming().iterations === Infinity,
      ),
  );
}

/** A page on a fake https origin; every request is answered from disk. */
export async function newHarnessPage(
  browser,
  {
    viewport,
    query = '',
    context: contextOptions = {},
    requests = [],
    now,
  } = {},
) {
  const context = await browser.newContext({
    viewport: viewport ?? { width: 1280, height: 800 },
    ...contextOptions,
  });
  await context.route(`${ORIGIN}/**`, (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/' || url.pathname === '/index.html')
      return route.fulfill({
        contentType: 'text/html',
        body: readFileSync(join(here, 'harness.html')),
      });
    if (url.pathname === '/fake-obsidian.js')
      return route.fulfill({
        contentType: 'text/javascript',
        body: readFileSync(join(here, 'fake-obsidian.js')),
      });
    if (url.pathname === '/main.js')
      return route.fulfill({
        contentType: 'text/javascript',
        body: readFileSync(join(buildDir, 'main.js')),
      });
    return route.fulfill({ status: 404, body: 'not found' });
  });
  const page = await context.newPage();
  page.on('request', (r) => requests.push(r.url()));
  const logs = [];
  page.on('console', (m) => logs.push(`${m.type()}: ${m.text()}`));
  page.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`));
  page.logs = logs;
  page.setDefaultTimeout(20000);
  if (now !== undefined) await page.addInitScript(stopDate, Date.parse(now));
  await page.goto(`${ORIGIN}/${query}`);
  return { context, page };
}

/**
 * The vault backup's debounce in the harness. The shipped 10 s would make up
 * most of the run; the order of events is the same with a shorter one.
 */
const BACKUP_DEBOUNCE_MS = 1000;
/** Long enough for a change to be saved (1.5 s debounce) and backed up: after it, a write that has not happened is not coming. */
export const BACKUP_SETTLE_MS = BACKUP_DEBOUNCE_MS + 3000;

/** Loads the built plugin and, as its first use would, the rest of it (lazy-start.mjs drives it without that). Fails if the backup's debounce is no longer the shipped 10 s, or is no longer where the harness shortens it. */
export async function startPlugin(page) {
  await page.evaluate(async (debounceMs) => {
    const code = await (await fetch('/main.js')).text();
    window.plugin = await window.harness.loadPlugin(code);
    await window.plugin.loadApp();
    const { backup } = window.plugin;
    if (backup.debounceMs !== 10_000)
      throw new Error(`unexpected backup debounce: ${backup.debounceMs}`);
    backup.debounceMs = debounceMs;
  }, BACKUP_DEBOUNCE_MS);
}

/** Pierces the shadow root of the Allotr host. */
export const inShadow = (page) => page.locator('.allotr-host');
export async function shadowText(page) {
  return page.evaluate(
    () => document.querySelector('.allotr-host')?.shadowRoot?.textContent ?? '',
  );
}
