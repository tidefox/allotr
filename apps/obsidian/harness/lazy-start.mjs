// Starting the plugin the way Obsidian does, with nothing asked of it: what is
// evaluated at launch, the loading screen, a leaf restored before the layout is
// ready, a failed load, and unloading part way through.
//   node harness/lazy-start.mjs [chromium|webkit|all]
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { openDemo } from './demo.mjs';
import { engines, newHarnessPage, shotDir } from './lib.mjs';

const which = process.argv[2] ?? 'all';
let failures = 0;
const check = (tag, name, ok, detail) => {
  if (!ok) failures++;
  console.log(
    `${ok ? 'PASS' : 'FAIL'} [${tag}] ${name}${detail ? ` (${detail})` : ''}`,
  );
};

/**
 * Traces the parts of the bundle that leave a mark when evaluated: React tells
 * the developer tools, Zod keeps a registry on the global, SQLite compiles its
 * WebAssembly.
 */
function probes() {
  window.evaluated = { react: 0, wasm: 0, database: 0 };
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    isDisabled: false,
    supportsFiber: true,
    renderers: new Map(),
    inject() {
      return ++window.evaluated.react;
    },
    onCommitFiberRoot() {},
    onCommitFiberUnmount() {},
    onPostCommitFiberRoot() {},
    onScheduleFiberRoot() {},
    checkDCE() {},
  };
  for (const name of ['instantiate', 'instantiateStreaming']) {
    const real = WebAssembly[name];
    WebAssembly[name] = (...args) => {
      window.evaluated.wasm++;
      return real(...args);
    };
  }
  const open = indexedDB.open.bind(indexedDB);
  indexedDB.open = (...args) => {
    window.evaluated.database++;
    if (window.breakDatabase) throw new Error('database blocked (simulated)');
    return open(...args);
  };
}

const evaluated = (page) =>
  page.evaluate(() => ({
    ...window.evaluated,
    zod: '__zod_globalRegistry' in globalThis ? 1 : 0,
  }));
const untouched = (marks) => Object.values(marks).every((n) => n === 0);

async function open(browser, query = '') {
  const { context, page } = await newHarnessPage(browser, {
    query: `?vault=start-${Math.random().toString(36).slice(2)}${query}`,
  });
  await page.addInitScript(probes);
  await page.reload();
  await page.evaluate(async () => {
    const code = await (await fetch('/main.js')).text();
    window.plugin = await window.harness.loadPlugin(code);
  });
  return { context, page };
}

/** The app is up: its frame in the shadow root and no loading screen. */
const appUp = (page) =>
  page.waitForFunction(
    () =>
      document.querySelector('.allotr-loading') === null &&
      document
        .querySelector('.allotr-host')
        ?.shadowRoot.querySelector('[data-shell]') != null,
  );

const leftovers = (page) =>
  page.evaluate(() => ({
    hosts: document.querySelectorAll('.allotr-host').length,
    screens: document.querySelectorAll('.allotr-loading').length,
    errors: document.querySelectorAll('.allotr-start-error').length,
    styles: document.querySelectorAll('head style[id^="allotr"]').length,
    listeners: window.harness.app.vault.listeners.length,
  }));

async function scenario(engine, browser) {
  const c = (name, ok, detail) => check(engine, name, ok, detail);

  // --- launch, then the first open
  {
    const { context, page } = await open(browser);
    const atLoad = await evaluated(page);
    c(
      'nothing heavy is evaluated at load',
      untouched(atLoad),
      JSON.stringify(atLoad),
    );

    // Read in the same task as the tap: nothing has been awaited yet.
    const tapped = await page.evaluate(() => {
      window.seen = [];
      window.harness.clickRibbon();
      const screen = document.querySelector('.allotr-loading');
      // Both the screen and the app under it, whenever the page changes.
      const look = () => {
        const app = document
          .querySelector('.allotr-host')
          ?.shadowRoot.querySelector('[data-shell]');
        window.seen.push(
          document.querySelector('.allotr-loading') !== null
            ? 'loading'
            : app
              ? 'app'
              : 'blank',
        );
      };
      new MutationObserver(look).observe(document.body, {
        childList: true,
        subtree: true,
      });
      return screen === null
        ? null
        : {
            busy: screen.getAttribute('aria-busy'),
            role: screen.getAttribute('role'),
            label: screen.querySelector('.allotr-loading-label')?.textContent,
            box: screen.getBoundingClientRect().toJSON(),
            background: getComputedStyle(screen).backgroundColor,
            host: document.querySelector('.allotr-host') !== null,
          };
    });
    c(
      'the loading screen is there at once, before anything loads',
      tapped !== null && !tapped.host && tapped.box.height > 300,
      JSON.stringify(tapped),
    );
    c(
      'it is announced as busy with a label',
      tapped?.busy === 'true' &&
        tapped.role === 'status' &&
        tapped.label === 'Allotr is loading',
    );
    c(
      'it takes Obsidian’s colours',
      tapped?.background === 'rgb(255, 255, 255)',
      tapped?.background,
    );
    await appUp(page);
    const seen = await page.evaluate(() => window.seen);
    c(
      'the app replaces it with no blank frame between',
      !seen.includes('blank'),
      [...new Set(seen)].join(),
    );
    const host = await page.evaluate(() =>
      document.querySelector('.allotr-host').getBoundingClientRect().toJSON(),
    );
    c(
      'the app takes the same box, so nothing jumps',
      JSON.stringify(host) === JSON.stringify(tapped?.box),
      `${JSON.stringify(tapped?.box)} ${JSON.stringify(host)}`,
    );
    const after = await evaluated(page);
    c(
      'the probes do see the app load',
      Object.values(after).every((n) => n > 0),
      JSON.stringify(after),
    );
    await context.close();
  }

  // --- dark scheme, on a phone
  {
    const { context, page } = await open(
      browser,
      '&platform=ios&layout=pending',
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => {
      document.body.className = 'theme-dark';
      return window.harness.restoreLeaf();
    });
    const phone = await page.evaluate(() => {
      const screen = document.querySelector('.allotr-loading');
      const nav = screen.querySelector('.allotr-nav').getBoundingClientRect();
      const bar = document
        .querySelector('.mobile-navbar')
        .getBoundingClientRect();
      return {
        background: getComputedStyle(screen).backgroundColor,
        nav: [nav.width, nav.bottom],
        navbar: bar.top,
      };
    });
    c(
      'dark scheme is followed',
      phone.background === 'rgb(27, 27, 27)',
      phone.background,
    );
    c(
      'the phone outline has its tab bar above Obsidian’s navbar',
      phone.nav[0] > 300 && phone.nav[1] <= phone.navbar + 0.5,
      JSON.stringify(phone),
    );
    mkdirSync(shotDir, { recursive: true });
    await page.screenshot({ path: join(shotDir, `${engine}-loading.png`) });
    await context.close();
  }

  // --- with a ledger, each part of the app is where its outline was
  for (const [name, view] of [
    ['phone', { width: 390, height: 844, touch: true }],
    ['desktop', { width: 1280, height: 800 }],
  ]) {
    const { page } = await openDemo(browser, view);
    await page.evaluate(() => window.plugin.runtime.flush());
    await page.reload();
    const { outline, app } = await page.evaluate(async () => {
      const code = await (await fetch('/main.js')).text();
      window.plugin = await window.harness.loadPlugin(code);
      window.harness.clickRibbon();
      const box = (el) => {
        const { top, height } = el.getBoundingClientRect();
        return [Math.round(top), Math.round(height)];
      };
      const parts = ['summary', 'strip', 'command'];
      const read = (find) =>
        Object.fromEntries(parts.map((part) => [part, box(find(part))]));
      const screen = document.querySelector('.allotr-loading');
      const outline = read((part) => screen.querySelector(`.allotr-${part}`));
      // Read as the screen goes, not once everything has settled.
      await new Promise((resolve) => {
        new MutationObserver((_, observer) => {
          if (screen.isConnected) return;
          observer.disconnect();
          resolve();
        }).observe(document.body, { childList: true, subtree: true });
      });
      const { shadowRoot } = document.querySelector('.allotr-host');
      return {
        outline,
        app: read((part) => shadowRoot.querySelector(`[data-slot="${part}"]`)),
      };
    });
    c(
      `on a ${name}, the outline gives way to the figures and nothing moves`,
      JSON.stringify(outline) === JSON.stringify(app),
      `${JSON.stringify(outline)} ${JSON.stringify(app)}`,
    );
    await page.context().close();
  }

  // --- a leaf restored at launch waits for the layout
  {
    const { context, page } = await open(browser, '&layout=pending');
    await page.evaluate(() => window.harness.restoreLeaf());
    await page.waitForTimeout(500);
    const waiting = await page.evaluate(() => ({
      screen: document.querySelectorAll('.allotr-loading').length,
      created: window.harness.app.vault.listeners.filter(
        (l) => l.name === 'create',
      ).length,
    }));
    const marks = await evaluated(page);
    c(
      'a restored leaf shows the screen and loads nothing before layout ready',
      waiting.screen === 1 && untouched(marks),
      JSON.stringify(marks),
    );
    c('no create listener before layout ready', waiting.created === 0);
    await page.evaluate(() => window.harness.layoutReady());
    await appUp(page);
    c('it loads once the layout is ready', true);
    c(
      'the create listener is registered then',
      await page.evaluate(
        () =>
          window.harness.app.vault.listeners.filter((l) => l.name === 'create')
            .length === 1,
      ),
    );
    await context.close();
  }

  // --- failure, then retry
  {
    const { context, page } = await open(browser);
    await page.evaluate(() => {
      window.breakDatabase = true;
      window.harness.clickRibbon();
    });
    await page.locator('.allotr-start-error').waitFor();
    const text = await page.locator('.allotr-start-error').textContent();
    c(
      'a failed load says what happened and how to fix it',
      /could not start/.test(text) &&
        /Try again/.test(text) &&
        /simulated/.test(text),
    );
    await page.getByRole('button', { name: 'Try again' }).click();
    await page.locator('.allotr-start-error').waitFor();
    c('it can fail again', true);
    await page.evaluate(() => {
      window.breakDatabase = false;
    });
    await page.getByRole('button', { name: 'Try again' }).click();
    await appUp(page);
    c('“Try again” then opens the app', true);
    await context.close();
  }

  // --- unload while loading: during the module, and during the database
  for (const [stage, yieldUntil] of [
    ['before anything loaded', null],
    ['while the database opens', 'database'],
  ]) {
    const { context, page } = await open(browser);
    await page.evaluate(async (mark) => {
      window.harness.clickRibbon();
      if (mark !== null)
        while (window.evaluated[mark] === 0)
          await new Promise((resolve) => setTimeout(resolve, 0));
      await window.harness.unloadPlugin(window.plugin);
    }, yieldUntil);
    await page.waitForTimeout(1500);
    const left = await leftovers(page);
    c(
      `unload ${stage} leaves nothing behind`,
      Object.values(left).every((n) => n === 0),
      JSON.stringify(left),
    );
    const errors = page.logs.filter((l) => /^(pageerror|error)/.test(l));
    c(
      `and raises no error (${stage})`,
      errors.length === 0,
      errors.slice(0, 2).join(' | '),
    );
    await context.close();
  }

  // --- a command with nothing open
  {
    const { context, page } = await open(browser);
    await page.evaluate(() =>
      window.harness.runCommand('Allotr: Export data to vault'),
    );
    await page.waitForFunction(() =>
      window.harness.state.notices.some((m) => /saved to/.test(m)),
    );
    c(
      'a command loads the app on demand',
      (await evaluated(page)).database > 0 &&
        (await page.locator('.allotr-host').count()) === 0,
    );
    await context.close();
  }
}

/**
 * A device with a ledger and its vault backup, started again: the plugin is
 * loaded as at launch, and `news` puts another device's diverged snapshot in
 * the vault.
 */
async function secondStart(browser, news) {
  const { context, page } = await open(browser);
  await page.evaluate(async () => {
    await window.plugin.loadApp();
    const runtime = await window.plugin.getRuntime();
    const response = await runtime.fetch('/v1/accounts', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-allotr-client': 'web',
      },
      body: JSON.stringify({
        name: 'Example checking',
        currency: 'USD',
        openingBalance: { amountMinor: 100000, currency: 'USD' },
      }),
    });
    if (!response.ok) throw new Error(await response.text());
    await runtime.flush();
    await window.plugin.backup.writeNow();
  });
  const files = await page.evaluate(() =>
    window.harness.dumpFiles('Allotr/devices/'),
  );
  const own = files.find((f) => f.path.endsWith('/latest.json'));
  if (own === undefined) throw new Error('the first start wrote no backup');
  await page.reload();
  await page.evaluate(
    async ({ files, own, news }) => {
      window.harness.loadFiles(files, false);
      if (news) {
        const text = own.data.replaceAll('Example checking', 'Example savings');
        const digest = await crypto.subtle.digest(
          'SHA-256',
          new TextEncoder().encode(text),
        );
        const sha256 = [...new Uint8Array(digest)]
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('');
        const dir = 'Allotr/devices/other-device';
        window.harness.loadFiles(
          [
            { path: `${dir}/latest.json`, data: text, mtime: Date.now() },
            {
              path: `${dir}/device.json`,
              data: JSON.stringify({
                format: 'allotr.device',
                id: 'other-device',
                name: 'Other desktop',
                savedAt: Date.now(),
                sha256,
                accounts: 1,
                entries: 1,
                ancestors: [],
              }),
              mtime: Date.now(),
            },
          ],
          false,
        );
      }
      window.harness.writes.length = 0;
      // The device check stalls on the other device's files until released, as
      // on a slow disk: what happens meanwhile is what the check has not seen.
      const { adapter } = window.harness.app.vault;
      const read = adapter.read;
      const released = new Promise((resolve) => (window.release = resolve));
      adapter.read = async (path) => {
        if (path.includes('/other-device/')) await released;
        return read(path);
      };
      const code = await (await fetch('/main.js')).text();
      window.plugin = await window.harness.loadPlugin(code);
    },
    { files, own, news },
  );
  return { context, page, mine: own.path };
}

/**
 * Opens the view and, as soon as the database is there, adds an account, saves
 * it and does `then`, without waiting for the device check.
 */
const changeBeforeTheCheck = (page, then) =>
  page.evaluate(async (then) => {
    window.harness.clickRibbon();
    await window.plugin.loadApp();
    const runtime = await window.plugin.getRuntime();
    await runtime.fetch('/v1/accounts', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-allotr-client': 'web',
      },
      body: JSON.stringify({
        name: 'Example wallet',
        currency: 'USD',
        openingBalance: { amountMinor: 500, currency: 'USD' },
      }),
    });
    if (then === 'write') {
      await runtime.flush();
      await window.plugin.backup.writeNow();
    } else if (then === 'hide') window.dispatchEvent(new Event('pagehide'));
    else await window.harness.unloadPlugin(window.plugin);
  }, then);

const wrote = (page, path) =>
  page.evaluate((path) => window.harness.writes.includes(path), path);

async function ordering(engine, browser) {
  const c = (name, ok, detail) => check(engine, name, ok, detail);
  for (const then of ['write', 'hide', 'unload']) {
    const { context, page, mine } = await secondStart(browser, true);
    await changeBeforeTheCheck(page, then);
    await page.waitForTimeout(2500);
    c(
      `another device has news: ${then} before the check is done writes nothing`,
      !(await wrote(page, mine)),
    );
    await page.evaluate(() => window.release());
    await page.waitForTimeout(1500);
    c(`nor once it is (${then})`, !(await wrote(page, mine)));
    if (then !== 'unload') {
      await page.locator('.modal').waitFor();
      c(`and the user is asked (${then})`, true);
      c(
        `and this device still writes nothing (${then})`,
        !(await wrote(page, mine)) &&
          (await page.evaluate(() => window.plugin.backup.isHeld)),
      );
    }
    await context.close();
  }
  for (const then of ['write', 'hide', 'unload']) {
    const { context, page, mine } = await secondStart(browser, false);
    await changeBeforeTheCheck(page, then);
    // The shipped debounce is 10 s: a write held back is scheduled again.
    const written = await page
      .waitForFunction((path) => window.harness.writes.includes(path), mine, {
        timeout: 15000,
      })
      .then(
        () => true,
        () => false,
      );
    c(`no news: the change reaches the vault after ${then}`, written);
    await context.close();
  }
}

for (const [name, engine] of Object.entries(engines)) {
  if (which !== 'all' && which !== name) continue;
  const browser = await engine.launch();
  try {
    await scenario(name, browser);
    await ordering(name, browser);
  } catch (error) {
    failures++;
    console.log(`FAIL [${name}] scenario ${String(error)}`);
  } finally {
    await browser.close();
  }
}
console.log(failures === 0 ? 'ALL PASS' : `${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);
