// What moves, for how long, and what must not (docs/ui.md §5): every CSS
// animation and transition the built plugin starts is recorded.
//   node harness/motion.mjs [chromium|webkit]
import { engines } from './lib.mjs';
import { openDemo } from './demo.mjs';

const engine = process.argv[2] ?? 'chromium';
let failures = 0;
function check(name, ok, detail = '') {
  if (!ok) failures += 1;
  console.log(
    `${ok ? 'ok  ' : 'FAIL'} ${name}${detail === '' ? '' : ` (${detail})`}`,
  );
}

/** Starts recording; `moved()` gives what has started since the last call. */
async function record(page) {
  await page.evaluate(() => {
    const root = document.querySelector('.allotr-host').shadowRoot;
    window.moves = [];
    window.shift = 0;
    const add = (target, name, kind) => {
      // The cursor and a loading pane are not movement.
      if (name === 'caret-blink' || name === 'skeleton-step') return;
      // From the style: on a busy machine a short one is over by now.
      const style = getComputedStyle(target);
      const list = (of) => style[kind + of].split(/, (?![^(]*\))/);
      const names = list(kind === 'animation' ? 'Name' : 'Property');
      const at = Math.max(0, names.indexOf(name));
      const ms = (of) => {
        const all = list(of);
        return parseFloat(all[at % all.length]) * 1000;
      };
      window.moves.push({
        name,
        ms: Math.round((ms('Duration') + ms('Delay')) * 1000) / 1000,
        on: target.closest('[data-slot=summary]') ? 'summary' : 'page',
      });
    };
    // An overlay that opens or closes is read from its style at once. Its
    // events are not enough: when a frame takes longer than the animation, the
    // overlay is gone, or done, before the browser says that it started.
    const overlay = '[data-entering], [data-exiting]';
    const read = new WeakMap();
    const readOverlays = () => {
      for (const top of root.querySelectorAll(overlay))
        for (const el of [top, ...top.querySelectorAll('*')])
          for (const name of getComputedStyle(el).animationName.split(', ')) {
            const seen = read.get(el) ?? new Set();
            if (name === 'none' || seen.has(name)) continue;
            read.set(el, seen.add(name));
            add(el, name, 'animation');
          }
    };
    new MutationObserver(readOverlays).observe(root, {
      subtree: true,
      childList: true,
      attributeFilter: ['data-entering', 'data-exiting'],
    });
    const note = (event) => {
      if (event.type === 'transitionrun')
        add(event.target, event.propertyName, 'transition');
      else if (!read.get(event.target)?.has(event.animationName))
        add(event.target, event.animationName, 'animation');
    };
    root.addEventListener('animationstart', note, true);
    root.addEventListener('transitionrun', note, true);
    if (PerformanceObserver.supportedEntryTypes.includes('layout-shift'))
      new PerformanceObserver((list) => {
        // Not the status line: its text changes length as it says `synced`.
        for (const entry of list.getEntries())
          if (entry.sources.some((s) => s.currentRect.y < innerHeight - 30))
            window.shift += entry.value;
      }).observe({ type: 'layout-shift' });
  });
  return async () => {
    await page.waitForTimeout(60);
    return page.evaluate(() => window.moves.splice(0));
  };
}
const say = (moves) =>
  moves.map((m) => `${m.name} ${String(m.ms)}`).join(', ') || 'nothing';
const only = (moves, name) => moves.filter((m) => m.name === name);

/** The single-key shortcuts work while the focus is in the app. */
async function key(page, app, name) {
  await app.locator('#content').evaluate((el) => {
    if (!el.getRootNode().activeElement) el.focus();
  });
  await page.keyboard.press(name);
}

/** Types an entry into the log panel and logs it. */
async function logEntry(page, app, amount) {
  await key(page, app, 'n');
  const log = app.getByRole('dialog', { name: 'Log an entry' });
  await log.waitFor();
  // The note brings its category along, one with room left in its budget.
  await page.keyboard.type(`${amount}Museum ticket`);
  await page.keyboard.press('Control+Enter');
  await log.waitFor({ state: 'detached' });
}

async function palette(page, app, text) {
  await key(page, app, ':');
  const list = app.getByRole('dialog', { name: 'Commands' });
  await list.waitFor();
  // Open before it closes again.
  await page.waitForTimeout(150);
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
  await list.waitFor({ state: 'detached' });
}

async function full(browser) {
  const { page, app, press, settle } = await openDemo(browser, {
    width: 1348,
    height: 982,
  });
  const moved = await record(page);

  // Every destination once, then again.
  for (const to of ['5', '4', '3', '2', '1']) {
    await key(page, app, to);
    await settle();
  }
  const first = await moved();
  check(
    'a page fills the first time, in 180 ms at most',
    only(first, 'cubes-fill').length > 0 && first.every((m) => m.ms <= 180),
    String(Math.max(...first.map((m) => m.ms))),
  );
  await page.evaluate(() => (window.shift = 0));
  for (const to of ['5', ']', '[', '4', ']', '[', '3', '2', '1']) {
    await key(page, app, to);
    await settle();
  }
  const again = (await moved()).filter((m) => m.on === 'page');
  const known = again.filter((m) => m.ms > 0);
  // `]` opens two sub-tabs that were not on screen yet.
  check(
    'going back to a page moves nothing but what is new',
    known.every((m) => /^(cubes-(fill|rise)|share-fill)$/.test(m.name)),
    say(again),
  );
  for (const to of ['5', ']', '[', '4', ']', '[', '3', '2', '1']) {
    await key(page, app, to);
    await settle();
  }
  const third = await moved();
  check('and then nothing at all', third.length === 0, say(third));

  // Another period is a new plot, the first time.
  await key(page, app, '5');
  await settle();
  const turn = async (name) => {
    await press(app.getByRole('button', { name: /^period/i }).first());
    await press(app.getByRole('menuitemradio', { name }).first());
    await settle();
    return only(await moved(), 'cubes-rise').length;
  };
  const turns = [await turn(/last cycle/i), await turn(/this cycle/i)];
  check(
    'another period rises once, and one seen before is there at once',
    turns[0] === 1 && turns[1] === 0,
    turns.join(', '),
  );

  // The list, by keyboard.
  await key(page, app, '3');
  await settle();
  await app.locator('[data-entry]').first().click();
  await settle();
  await moved();
  await page.evaluate(() => (window.shift = 0));
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowDown');
  await settle();
  const walked = await moved();
  const shift = await page.evaluate(() => window.shift);
  check('walking the entries moves nothing', walked.length === 0, say(walked));
  check('and shifts nothing', shift === 0, String(shift));

  // One entry.
  await key(page, app, '1');
  await settle();
  await moved();
  await logEntry(page, app, '12');
  await settle();
  await page.waitForTimeout(300);
  const logged = await moved();
  check(
    'an entry lights its own row once',
    only(logged, 'row-fresh').length === 1 &&
      only(logged, 'row-fresh')[0].ms === 150,
    say(logged),
  );
  const rises = only(logged, 'cubes-rise');
  check(
    'an entry adds its own cubes and the plot does not rise again',
    rises.length >= 1 &&
      rises.length <= 2 &&
      rises.every((m) => m.ms === 120) &&
      only(logged, 'cubes-fill').length === 0 &&
      only(logged, 'share-fill').length === 0,
    say(rises),
  );
  check(
    'the digits of left today that changed turn over',
    only(logged, 'glyph-turn').length > 0 &&
      only(logged, 'glyph-turn').every((m) => m.ms <= 180),
  );

  // The mark of a toggle.
  await press(app.getByRole('radio', { name: 'total' }));
  await settle();
  const toggled = await moved();
  check(
    'the mark of a toggle slides in 100 ms, and the plot is there at once',
    only(toggled, 'translate').some((m) => m.ms === 100) &&
      only(toggled, 'cubes-rise').length === 0,
    say(toggled),
  );

  // The palette, and the command that stops it all.
  await palette(page, app, 'dashboard');
  const opened = await moved();
  check(
    'the palette opens and closes in 100 ms',
    ['snap-in', 'snap-out'].every((name) => {
      const seen = only(opened, name);
      return seen.length > 0 && seen.every((m) => m.ms === 100);
    }),
    say(opened),
  );
  await palette(page, app, 'motion off');
  const kept = await page.evaluate(() => ({
    stored: localStorage.getItem('allotr.motion'),
    painted: document
      .querySelector('.allotr-host')
      .shadowRoot.querySelector('.ar').dataset.motion,
  }));
  check(
    '`motion off` is painted and kept',
    kept.stored === 'off' && kept.painted === 'off',
    JSON.stringify(kept),
  );
  await still(page, app, moved, press, settle, 'motion off');
  await palette(page, app, 'motion full');
  await moved();
  await palette(page, app, 'zzz');
  const back = await moved();
  check(
    '`motion full` brings it back',
    only(back, 'snap-in').some((m) => m.ms === 100),
    say(back),
  );
  const errors = page.logs.filter((l) => /^(error|pageerror)/.test(l));
  check('no errors', errors.length === 0, errors.join(' | '));
  await page.context().close();
}

/** Nothing takes any time: overlays, toggles, a key, an entry. */
async function still(page, app, moved, press, settle, name) {
  await moved();
  await logEntry(page, app, '7');
  await settle();
  for (const view of ['day', 'total', 'day'])
    await press(app.getByRole('radio', { name: view, exact: true }));
  await palette(page, app, 'dashboard');
  await settle();
  const moves = await moved();
  check(
    `${name}: everything is there at once`,
    moves.every((m) => m.ms <= 0.01),
    say(moves.filter((m) => m.ms > 0.01)),
  );
  const pressed = app.getByRole('button', { name: /plan/ });
  await pressed.hover();
  const top = async () => (await pressed.boundingBox()).y;
  const before = await top();
  await page.mouse.down();
  await page.waitForTimeout(80);
  const after = await top();
  await page.mouse.move(2, 2);
  await page.mouse.up();
  check(`${name}: a button stays where it is`, before === after);
}

async function reduced(browser) {
  const { page, app, press, settle } = await openDemo(browser, {
    width: 1348,
    height: 982,
    reducedMotion: true,
  });
  const moved = await record(page);
  await still(page, app, moved, press, settle, 'reduced motion');
  await page.context().close();
}

const browser = await engines[engine].launch();
try {
  await Promise.all([full(browser), reduced(browser)]);
} finally {
  await browser.close();
}
process.exit(failures === 0 ? 0 : 1);
