// Drives the built plugin in Chromium and WebKit through a fake Obsidian.
//   node harness/run.mjs [chromium|webkit|all] [--no-seed]
import './watchdog.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  engines,
  newHarnessPage,
  ORIGIN,
  shotDir,
  startPlugin,
} from './lib.mjs';

const which =
  process.argv[2] && !process.argv[2].startsWith('--')
    ? process.argv[2]
    : 'all';
const skipSeed = process.argv.includes('--no-seed');
mkdirSync(shotDir, { recursive: true });
const results = [];
let failures = 0;

function check(engine, tag, name, ok, detail = '') {
  results.push({ engine, tag, name, ok: Boolean(ok), detail: String(detail) });
  if (!ok) failures++;
  console.log(
    `${ok ? 'PASS' : 'FAIL'} [${engine} ${tag}] ${name}${detail ? ` -- ${detail}` : ''}`,
  );
}

const leftToday = (page) =>
  page.evaluate(() => {
    const text =
      document.querySelector('.allotr-host')?.shadowRoot?.textContent ?? '';
    const m = /left today\s*(-?\$[\d,.]+)/.exec(text);
    return m ? m[1] : null;
  });

async function openAllotr(page) {
  await page.evaluate(() => window.harness.clickRibbon());
  await page.waitForSelector('.allotr-host', { timeout: 20000 });
  await page.getByText('left today').first().waitFor({ timeout: 20000 });
}

async function scenario(
  engine,
  browser,
  { tag, viewport, platform, seed, nodeLike },
) {
  const requests = [];
  const query = `?platform=${platform}`;
  const { context, page } = await newHarnessPage(browser, {
    viewport,
    query,
    requests,
  });
  if (nodeLike)
    await page
      .addInitScript(() => {
        // What Obsidian desktop (Electron) exposes and mobile does not.
        window.process = {
          versions: { node: '22.0.0', electron: '30.0.0' },
          type: 'renderer',
          env: {},
          platform: 'darwin',
        };
        window.require = () => {
          throw new Error('require is not for plugins in this test');
        };
      })
      .then(() => page.reload());
  const c = (name, ok, detail) => check(engine, tag, name, ok, detail);
  const shot = (name) =>
    page.screenshot({ path: join(shotDir, `${engine}-${tag}-${name}.png`) });

  await startPlugin(page);
  await openAllotr(page);

  // --- rendering inside the shadow root
  const facts = await page.evaluate(() => {
    const host = document.querySelector('.allotr-host');
    const sr = host.shadowRoot;
    const wrapper = sr.querySelector('.ar');
    const frame = sr.querySelector('.frame');
    const cs = frame && getComputedStyle(frame);
    return {
      hasShadow: Boolean(sr),
      wrapperTheme: wrapper?.dataset.theme,
      rootTheme: document.documentElement.dataset.theme ?? null,
      rootStyleAttr: document.documentElement.getAttribute('style'),
      bg: wrapper && getComputedStyle(wrapper).backgroundColor,
      fontSize: wrapper && getComputedStyle(wrapper).fontSize,
      cube: cs?.getPropertyValue('--u'),
      containerType: cs && cs.containerType,
      fontOk: document.fonts.check('12px "Allotr JetBrains Mono"'),
      fontFaces: [...document.fonts]
        .filter((f) => f.family.includes('Allotr'))
        .map((f) => f.status)
        .join(','),
      outerHasApp: Boolean(document.querySelector('.frame')),
      bodyChildren: document.body.children.length,
    };
  });
  c('app renders inside a shadow root', facts.hasShadow && !facts.outerHasApp);
  c(
    'theme attributes stay off the page <html>',
    facts.rootTheme === null && facts.rootStyleAttr === null,
    `theme=${facts.rootTheme} style=${facts.rootStyleAttr}`,
  );
  c(
    'wrapper carries data-theme',
    facts.wrapperTheme === 'light',
    facts.wrapperTheme,
  );
  // A registered property reads in px; an unregistered one as written.
  c('the cube resolves (@property hoisted)', facts.cube === '8px', facts.cube);
  // The body text size (--fs-base, a cube ÷ 0.6), not the 16 px root size.
  c(
    'wrapper text size is the body size',
    parseFloat(facts.fontSize).toFixed(1) === '13.3',
    facts.fontSize,
  );
  c(
    'container queries on the frame',
    facts.containerType === 'inline-size',
    facts.containerType,
  );
  c('font faces in document.head load', facts.fontOk, facts.fontFaces);
  await shot('01-setup');

  // --- first run: setup through the UI, then an account
  await page.getByRole('button', { name: 'Continue' }).click();
  // The step before stays in the page, hidden, so wait for the next question.
  await page.getByRole('button', { name: /Payday each month/ }).waitFor();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Everyday');
  await page.getByRole('textbox', { name: /Opening balance/ }).fill('2500');
  await page.getByRole('button', { name: 'Add account' }).click();
  await page.getByRole('button', { name: /Skip the rest of setup/ }).click();
  await page
    .getByText(/^dashboard$/)
    .first()
    .waitFor();
  await page.waitForTimeout(800);
  const before = await leftToday(page);
  c(
    'first-run setup works; account created',
    before !== null && before !== '$0.00',
    `left today ${before}`,
  );
  await shot('02-dashboard');

  // --- phone: the frame sits above Obsidian's floating navbar
  if (platform !== 'desktop') {
    const geometry = () =>
      page.evaluate(() => {
        const sr = document.querySelector('.allotr-host').shadowRoot;
        const nav = document.querySelector('.mobile-navbar');
        const navRect = nav.getBoundingClientRect();
        const targets = {
          '+ log': sr.querySelector('button[aria-label="Log an entry"]'),
          'commands button': sr.querySelector(
            '[data-slot="command"] button[aria-label="Commands"]',
          ),
          'command line': sr.querySelector('input[aria-label="Command line"]'),
          ...Object.fromEntries(
            [...sr.querySelectorAll('nav[data-slot="nav"] a')].map((a) => [
              `tab ${a.textContent.trim()}`,
              a,
            ]),
          ),
        };
        const out = {};
        for (const [name, el] of Object.entries(targets)) {
          if (!el) {
            out[name] = { missing: true };
            continue;
          }
          const r = el.getBoundingClientRect();
          const hit = sr.elementFromPoint(
            r.left + r.width / 2,
            r.top + r.height / 2,
          );
          const outer = document.elementFromPoint(
            r.left + r.width / 2,
            r.top + r.height / 2,
          );
          out[name] = {
            bottom: Math.round(r.bottom),
            above: r.bottom <= navRect.top + 0.5,
            hit:
              Boolean(hit) &&
              (el === hit || el.contains(hit) || hit.contains(el)),
            outerIsHost: outer?.classList.contains('allotr-host') ?? false,
          };
        }
        const host = document.querySelector('.allotr-host');
        return {
          navTop: Math.round(navRect.top),
          hostBottom: Math.round(host.getBoundingClientRect().bottom),
          inset: host.style.getPropertyValue('--allotr-bottom-inset'),
          targets: out,
        };
      });
    const g = await geometry();
    const names = Object.keys(g.targets);
    const bad = names.filter(
      (n) =>
        g.targets[n].missing ||
        !g.targets[n].above ||
        !g.targets[n].hit ||
        !g.targets[n].outerIsHost,
    );
    c(
      'phone: + log, commands, command line and all five tabs sit above the navbar and hit-test to themselves',
      names.length >= 8 && bad.length === 0,
      `navTop=${g.navTop} inset=${g.inset} bad=${bad.join(',')} ${JSON.stringify(g.targets)}`,
    );
    c(
      'phone: inset is the measured overlap',
      Math.abs(parseFloat(g.inset) - (g.hostBottom - g.navTop)) < 1.5 &&
        parseFloat(g.inset) > 40,
      `inset=${g.inset} hostBottom=${g.hostBottom} navTop=${g.navTop}`,
    );
    await shot('02b-above-navbar');
    // The navbar hides (keyboard, fullscreen): the frame takes the space back.
    await page.evaluate(() => {
      document.querySelector('.mobile-navbar').style.display = 'none';
    });
    await page
      .waitForFunction(
        () =>
          document
            .querySelector('.allotr-host')
            .style.getPropertyValue('--allotr-bottom-inset') === '0px',
        null,
        { timeout: 5000 },
      )
      .catch(() => undefined);
    const hidden = await geometry().catch(() => null);
    const hiddenInset = await page.evaluate(() =>
      document
        .querySelector('.allotr-host')
        .style.getPropertyValue('--allotr-bottom-inset'),
    );
    c(
      'phone: inset drops to 0 when the navbar hides',
      hiddenInset === '0px',
      hiddenInset,
    );
    await page.evaluate(() => {
      document.querySelector('.mobile-navbar').style.display = 'flex';
    });
    await page
      .waitForFunction(
        () =>
          parseFloat(
            document
              .querySelector('.allotr-host')
              .style.getPropertyValue('--allotr-bottom-inset'),
          ) > 40,
        null,
        { timeout: 5000 },
      )
      .catch(() => undefined);
    // A shorter viewport (virtual keyboard or rotation): still above the navbar.
    await page.setViewportSize({ width: 390, height: 600 });
    await page.waitForTimeout(400);
    const g2 = await geometry();
    const bad2 = Object.keys(g2.targets).filter(
      (n) =>
        g2.targets[n].missing || !g2.targets[n].above || !g2.targets[n].hit,
    );
    c(
      'phone: still above the navbar after the viewport shrinks',
      bad2.length === 0 &&
        Math.abs(parseFloat(g2.inset) - (g2.hostBottom - g2.navTop)) < 1.5,
      `navTop=${g2.navTop} inset=${g2.inset} bad=${bad2.join(',')}`,
    );
    await shot('02c-short-viewport');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(400);
    void hidden;
  }

  // --- a menu opens inside the shadow root
  await page.getByRole('button', { name: 'Account to log into' }).click();
  await page.getByRole('menu').waitFor();
  const menuWhere = await page.evaluate(() => ({
    inShadow: Boolean(
      document
        .querySelector('.allotr-host')
        .shadowRoot.querySelector('[role=menu]'),
    ),
    inPortal: Boolean(
      document
        .querySelector('.allotr-host')
        .shadowRoot.querySelector('.ar-portals [role=menu]'),
    ),
    inLight: Boolean(document.querySelector('[role=menu]')),
    rect: (() => {
      const m = document
        .querySelector('.allotr-host')
        .shadowRoot.querySelector('[role=menu]')
        .getBoundingClientRect();
      return [
        Math.round(m.x),
        Math.round(m.y),
        Math.round(m.width),
        Math.round(m.height),
      ];
    })(),
  }));
  c(
    'menu opens in the shadow portal container',
    menuWhere.inShadow && menuWhere.inPortal && !menuWhere.inLight,
    JSON.stringify(menuWhere),
  );
  await shot('03-menu');
  await page.keyboard.press('Escape');
  await page
    .getByRole('menu')
    .waitFor({ state: 'detached' })
    .catch(() => undefined);

  // --- add an entry through the command line; keyboard stays inside the view
  const input = page.getByRole('textbox', { name: 'Command line' });
  await input.click();
  await page.evaluate(() => {
    window.harness.state.hotkeyHits.length = 0;
  });
  await input.pressSequentially('-8.40 lunch f/,', { delay: 10 });
  const typed = await input.inputValue();
  const leaked = await page.evaluate(
    () => window.harness.state.hotkeyHits.length,
  );
  c(
    'typing in the view does not reach Obsidian hotkeys',
    leaked === 0 && typed.endsWith('f/,'),
    `leaked=${leaked} value=${typed}`,
  );
  await input.fill('');
  // The line is read as it is typed, and Enter never logs one it cannot read.
  await input.pressSequentially('8.40 lunch', { delay: 10 });
  await page.getByText('8.40 needs a sign').waitFor();
  await input.press('Enter');
  await page.waitForTimeout(300);
  c(
    'Enter leaves a line that cannot be logged where it is',
    (await input.inputValue()) === '8.40 lunch' &&
      (await leftToday(page)) === before,
  );
  await input.fill('');
  // An expense through the log panel: the amount takes typing at once and
  // letters go on to the note.
  await page.getByRole('button', { name: 'Log an entry' }).click();
  const dialog = page.getByRole('dialog', { name: 'Log an entry' });
  await dialog.waitFor();
  await page.keyboard.type('12.50Corner cafe');
  c(
    'the log panel takes the amount, then the note',
    (await dialog.getByRole('textbox', { name: /Amount/ }).inputValue()) ===
      '12.50' &&
      (await dialog.getByRole('combobox').inputValue()) === 'Corner cafe',
  );
  await page.keyboard.press('Enter');
  await dialog.getByRole('alert').getByText('Choose a category.').waitFor();
  await dialog.locator('[data-tray=category] button').first().press('Enter');
  // A phone marks it in its grid of categories instead of on a button.
  await dialog
    .getByRole('button', { name: /^Category: / })
    .or(dialog.locator('[role=option][aria-checked=true]'))
    .waitFor();
  await page.keyboard.press('Enter');
  await dialog.waitFor({ state: 'hidden' });
  await page.waitForTimeout(1200);
  let after = await leftToday(page);
  c(
    'adding an entry changes "left today"',
    after !== null && after !== before,
    `${before} -> ${after}`,
  );
  await shot('04-after-entry');
  // Entries one after the other, as fast as keys can be sent: the next one is
  // typed while the panel before it is saved and slides out.
  const amounts = () =>
    page.evaluate(async () => {
      const runtime = await window.plugin.getRuntime();
      const response = await runtime.fetch('/v1/transactions?limit=3');
      const { transactions } = await response.json();
      return transactions.map(
        (t) => `${t.note} ${t.postings[0].amount.amountMinor}`,
      );
    });
  await page.getByRole('button', { name: 'Log an entry' }).click();
  await dialog.waitFor();
  for (const [index, amount] of ['1.25', '2.25', '3.25'].entries()) {
    if (index > 0) await page.keyboard.press('n');
    await page.keyboard.type(`${amount}Corner cafe`);
    await page.keyboard.press('Control+Enter');
  }
  await dialog.waitFor({ state: 'hidden' });
  await page.waitForTimeout(1200);
  const made = await amounts();
  c(
    'no key is lost between entries logged one after the other',
    made.map((entry) => entry.replace('-', '')).join() ===
      'Corner cafe 325,Corner cafe 225,Corner cafe 125',
    made.join(', '),
  );

  // One refused while the next is typed waits, also after that one is logged.
  await page.evaluate(async () => {
    const { app } = await window.plugin.getRuntime();
    const real = app.fetch;
    app.fetch = (request) => {
      if (
        request.method !== 'POST' ||
        new URL(request.url).pathname !== '/v1/transactions'
      )
        return real.call(app, request);
      app.fetch = real;
      return new Response(JSON.stringify({ title: 'No', status: 422 }), {
        status: 422,
        headers: { 'content-type': 'application/problem+json' },
      });
    };
  });
  await page.getByRole('button', { name: 'Log an entry' }).click();
  await dialog.waitFor();
  await page.keyboard.type('4.25Corner cafe');
  await page.keyboard.press('Control+Enter');
  await page.keyboard.press('n');
  await page.keyboard.type('5.25Corner cafe');
  // Long enough for the refusal: it finds the second one open, and waits.
  await page.waitForTimeout(600);
  await page.keyboard.press('Control+Enter');
  await dialog.waitFor({ state: 'hidden' });
  await page.waitForTimeout(1200);
  const [second] = await amounts();
  await page.getByRole('button', { name: 'open it' }).click();
  await dialog.waitFor();
  await page.keyboard.press('Control+Enter');
  await dialog.waitFor({ state: 'hidden' });
  await page.waitForTimeout(1200);
  const [again] = await amounts();
  c(
    'an entry refused while the next is typed is kept and can be logged',
    second === 'Corner cafe -525' && again === 'Corner cafe -425',
    `${second}, ${again}`,
  );
  after = await leftToday(page);
  // Unmodified keys outside inputs do not leak; Ctrl/Cmd chords still do.
  await page.getByRole('button', { name: 'Log an entry' }).focus();
  await page.evaluate(() => {
    window.harness.state.hotkeyHits.length = 0;
  });
  await page.keyboard.press('Control+KeyP');
  const chord = await page.evaluate(
    () => window.harness.state.hotkeyHits.length,
  );
  c(
    'modified chords outside inputs still reach Obsidian',
    chord >= 1,
    `hits=${chord}`,
  );

  // --- dark mode follows body.theme-dark
  await page.evaluate(() => {
    document.body.classList.replace('theme-light', 'theme-dark');
  });
  await page.waitForTimeout(300);
  const dark = await page.evaluate(() => {
    const w = document
      .querySelector('.allotr-host')
      .shadowRoot.querySelector('.ar');
    return {
      theme: w.dataset.theme,
      bg: getComputedStyle(w).backgroundColor,
      canvas: getComputedStyle(w).getPropertyValue('--canvas').trim(),
    };
  });
  c(
    'follows Obsidian dark theme',
    dark.theme === 'dark' && dark.bg !== facts.bg,
    JSON.stringify(dark),
  );
  await shot('05-dark');
  await page.evaluate(() => {
    document.body.classList.replace('theme-dark', 'theme-light');
  });

  // --- a second leaf shares the runtime
  const shared = await page.evaluate(async () => {
    const p = window.plugin;
    const rt = await p.getRuntime();
    const leaf = p.app.workspace.getLeaf('tab');
    await leaf.setViewState({ type: 'allotr-view', active: true });
    await new Promise((r) => setTimeout(r, 1500));
    const hosts = document.querySelectorAll('.allotr-host').length;
    const same = (await p.getRuntime()) === rt;
    const qc = rt.shared.queryClient !== undefined;
    await leaf.detach();
    return { hosts, same, qc, views: p.views.size };
  });
  c(
    'several leaves share one runtime',
    shared.hosts === 2 && shared.same && shared.qc && shared.views === 1,
    JSON.stringify(shared),
  );

  // --- persistence: the debounced save (no manual flush), then reload
  await page.waitForTimeout(2500);
  const autoSaved = await page.evaluate(
    () => window.plugin.runtime.timings.lastSaveMs,
  );
  const savedBefore = undefined;
  c(
    'debounced save ran by itself after the write',
    autoSaved !== undefined,
    `lastSaveMs=${autoSaved}`,
  );
  const saved = await page.evaluate(() => ({
    ms: window.plugin.runtime.timings.lastSaveMs,
    bytes: window.plugin.runtime.timings.lastSaveBytes,
  }));
  c('saved to IndexedDB', saved.bytes > 100000, JSON.stringify(saved));
  await page.reload();
  await startPlugin(page);
  await openAllotr(page);
  await page.waitForTimeout(800);
  const reloaded = await leftToday(page);
  const onSetup = (await page.getByText(/Step \d of 5/).count()) > 0;
  c(
    'reload keeps the data',
    reloaded === after && !onSetup,
    `${after} -> ${reloaded}, setupShown=${onSetup}`,
  );
  const timings = await page.evaluate(() => window.plugin.runtime.timings);
  c(
    'opened from the stored blob',
    timings.openFromBlobMs !== undefined && timings.migrationsApplied === 0,
    JSON.stringify(timings),
  );
  await shot('06-after-reload');

  // --- diagnostics
  await page.evaluate(() => window.harness.runCommand('Allotr: Diagnostics'));
  await page.getByText('Allotr spike S1 report').waitFor();
  let report = await page.locator('.allotr-diagnostics-output').textContent();
  c(
    'diagnostics show platform, features and timings',
    /isDesktopApp=|isIosApp=/.test(report) &&
      /WebAssembly: yes/.test(report) &&
      /migrations:/.test(report) &&
      /View Transitions:/.test(report) &&
      /## Layout/.test(report) &&
      (platform === 'desktop'
        ? /off \(not mobile\)/.test(report)
        : /method: element/.test(report) &&
          /navbar rect: top/.test(report) &&
          /safe-area-inset-bottom/.test(report)),
    report.split('\n').slice(5, 9).join(' | '),
  );
  await shot('07-diagnostics');
  if (seed) {
    await page.getByRole('button', { name: 'Seed 5k' }).click();
    await page.waitForFunction(
      () =>
        /5000 rows/.test(
          document.querySelector('.allotr-diagnostics-output')?.textContent ??
            '',
        ),
      null,
      { timeout: 240000 },
    );
    report = await page.locator('.allotr-diagnostics-output').textContent();
    const seedLine = report
      .split('\n')
      .filter((l) => /5000 rows|cold|warm/.test(l))
      .join(' | ');
    c(
      '5k seed benchmark completes',
      /5000 rows: build/.test(report) && /status 200/.test(report),
      seedLine,
    );
    const stillMine = await leftToday(page);
    c(
      'seeding did not touch the real database',
      stillMine === after,
      `${stillMine}`,
    );
    await shot('08-diagnostics-5k');
  }
  await page
    .context()
    .grantPermissions(['clipboard-read', 'clipboard-write'])
    .catch(() => undefined);
  await page.getByRole('button', { name: 'Copy report' }).click();
  await page.waitForTimeout(300);
  const notices = await page.evaluate(() =>
    window.harness.state.notices.slice(),
  );
  c(
    'copy report gives feedback',
    notices.some((n) => /copied|copy it by hand/i.test(n)),
    notices.join(' | '),
  );
  writeFileSync(join(shotDir, `..`, `report-${engine}-${tag}.md`), report);
  await page.evaluate(() =>
    document.querySelector('.modal-container')?.remove(),
  );

  // --- lifecycle
  await page.evaluate(async () => {
    await window.harness.unloadPlugin(window.plugin);
  });
  await page.waitForTimeout(300);
  const gone = await page.evaluate(() => ({
    hosts: document.querySelectorAll('.allotr-host').length,
    fonts: Boolean(document.getElementById('allotr-spike-fonts')),
    props: Boolean(document.getElementById('allotr-spike-properties')),
    marker: Boolean(document.getElementById('react-aria-pressable-style')),
  }));
  c(
    'unload removes view and injected head styles',
    gone.hosts === 0 && !gone.fonts && !gone.props && !gone.marker,
    JSON.stringify(gone),
  );
  await startPlugin(page);
  await openAllotr(page);
  c('plugin can be re-enabled after unload', (await leftToday(page)) === after);

  // --- network
  const external = requests.filter((u) => {
    if (u.startsWith('data:') || u.startsWith('blob:')) return false;
    return !u.startsWith(`${ORIGIN}/`);
  });
  const apiOnNetwork = requests.filter((u) => /\/v1\//.test(u));
  c(
    'no request leaves the page (only harness files)',
    external.length === 0 && apiOnNetwork.length === 0,
    `external=${external.slice(0, 3)} api=${apiOnNetwork.slice(0, 3)}`,
  );
  const errors = page.logs.filter((l) => /^(pageerror|error)/.test(l));
  c(
    'no console errors or page errors',
    errors.length === 0,
    errors.slice(0, 3).join(' | '),
  );
  await context.close();
}

const engineNames = which === 'all' ? ['chromium', 'webkit'] : [which];
for (const engine of engineNames) {
  const browser = await engines[engine].launch();
  console.log(`--- ${engine} ${browser.version()}`);
  const safe = async (opts) => {
    try {
      await scenario(engine, browser, opts);
    } catch (error) {
      check(
        engine,
        opts.tag,
        'scenario ran to the end',
        false,
        String(error).split('\n')[0],
      );
    }
  };
  await safe({
    tag: 'desktop',
    viewport: { width: 1280, height: 800 },
    platform: 'desktop',
    seed: !skipSeed,
    nodeLike: false,
  });
  await safe({
    tag: 'desktop-node',
    viewport: { width: 1000, height: 700 },
    platform: 'desktop',
    seed: false,
    nodeLike: true,
  });
  await safe({
    tag: 'phone',
    viewport: { width: 390, height: 844 },
    platform: 'ios',
    seed: false,
    nodeLike: false,
  });
  await browser.close();
}
writeFileSync(
  resolve(shotDir, '../harness-results.json'),
  JSON.stringify(results, null, 2),
);
console.log(`\n${results.length - failures}/${results.length} checks passed`);
process.exit(failures === 0 ? 0 : 1);
