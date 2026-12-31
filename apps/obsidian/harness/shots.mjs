// Pictures of the built plugin with the demo ledger (demo.mjs), to look at a
// change in every size and scheme. Build first: `pnpm build`.
//   node harness/shots.mjs [--out DIR] [--only prefix,prefix]
//     [--size desktop|laptop|tablet|phone|small] [--scheme dark|light]
//     [--cube 7|8|9]
// `--only budget,log` matches the start of a shot's name, and
// `--size` and `--scheme` take a comma-separated list too. Prints page
// errors, console errors and what scrolls sideways; exits 1 on a page error.
import './watchdog.mjs';
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { openDemo } from './demo.mjs';
import { engines, shotDir } from './lib.mjs';

// --- what is captured -------------------------------------------------------

const sizes = {
  desktop: { width: 1440, height: 900 },
  laptop: { width: 1280, height: 800 },
  tablet: { width: 820, height: 1000 },
  phone: { width: 390, height: 780, touch: true },
  small: { width: 360, height: 740, touch: true },
};
const schemes = ['dark', 'light'];

/** Every screen, by the path `go` takes; the shot is named after it. */
const screens = [
  'dashboard',
  'accounts',
  'accounts/on-budget',
  'accounts/off-budget',
  'accounts/credit',
  'transactions',
  'budget/budgets',
  'budget/pools',
  'budget/bills',
  'budget/goals',
  'budget/ious',
  'budget/cover-order',
  'reports/summary',
  'reports/trends',
  'reports/plan',
  'reports/calendar',
  'reports/cycles',
  'settings/money',
  'settings/categories',
  'settings/policies',
  'settings/app',
  'settings/data',
];

const button = (app, name) => app.getByRole('button', { name }).first();
const openLog = async ({ app, press, page }, typed = '') => {
  await press(button(app, 'Log an entry'));
  await app.getByRole('dialog', { name: 'Log an entry' }).waitFor();
  // The panel goes on with what an earlier shot left in it.
  const startOver = app.getByRole('button', { name: 'start over' });
  if (await startOver.isVisible()) await press(startOver);
  await page.keyboard.type(typed);
};
/** A phone folds the panel's switches away. */
const unfold = async ({ app, press }) => {
  const options = button(app, 'options');
  if (await options.isVisible()) await press(options);
};
const openEntry = ({ app, press }) =>
  press(app.getByText('Green Basket, big shop').first());

/**
 * Overlays: the screen each opens over, how to open it, and what shows that
 * it is open. An opener that no longer fits the UI is a warning, not an end
 * to the run, so change it here when the UI changes. `sizes` limits a shot.
 */
const overlays = [
  { name: 'log', on: 'dashboard', open: openLog, shows: 'dialog' },
  {
    name: 'log-note',
    on: 'dashboard',
    open: async (demo) => {
      await openLog(demo, '42.80Lucky');
      await demo.press(demo.app.getByRole('option', { name: /Lucky Noodle/ }));
      await demo.app.getByText('takes').waitFor();
    },
    shows: 'dialog',
  },
  {
    name: 'log-payee',
    on: 'dashboard',
    open: async (demo) => {
      await openLog(demo, '42.80Lucky');
      await unfold(demo);
      await demo.press(button(demo.app, /^payee$/));
      await demo.app
        .getByRole('textbox', { name: 'Payee (optional)' })
        .waitFor();
    },
    shows: 'dialog',
  },
  {
    name: 'log-people',
    on: 'dashboard',
    open: async (demo) => {
      await openLog(demo, '64.20Olive Yard');
      await unfold(demo);
      await demo.press(button(demo.app, 'split with people'));
      await demo.press(button(demo.app, 'Theo'));
      await demo.press(button(demo.app, 'Maya'));
      await demo.app.getByText('takes').waitFor();
    },
    shows: 'dialog',
  },
  {
    name: 'log-moved',
    on: 'dashboard',
    open: async (demo) => {
      await openLog(demo, '=150');
    },
    shows: 'dialog',
  },
  {
    name: 'command-line',
    on: 'dashboard',
    open: async ({ app, press, page }) => {
      await press(app.getByRole('textbox', { name: 'Command line' }));
      await page.keyboard.type('-8.40 groc');
    },
    shows: 'status',
  },
  {
    name: 'commands',
    on: 'dashboard',
    open: ({ app, press }) =>
      press(app.getByRole('button', { name: 'Commands' }).first()),
    shows: 'dialog',
  },
  ...[
    ['budget-budget-sheet', 'budget/budgets', /^add a budget$/i],
    ['budget-pool-sheet', 'budget/pools', /^add a pool$/i],
    ['budget-move-sheet', 'budget/pools', /^move money out of budget$/i],
    ['budget-bill-sheet', 'budget/bills', /^(add|new) (a )?bill$/i],
    ['budget-goal-sheet', 'budget/goals', /^add a goal$/i],
    ['budget-iou-sheet', 'budget/ious', /^record money you lent$/i],
    ['budget-repay-sheet', 'budget/ious', /^got it priya$/i],
  ].map(([name, on, opener]) => ({
    name,
    on,
    open: ({ app, press }) => press(button(app, opener)),
    shows: 'dialog',
  })),
  {
    name: 'budget-payday-sheet',
    on: 'budget/budgets',
    open: async ({ app, press, page }) => {
      await press(app.getByRole('button', { name: 'Commands' }).first());
      await app.getByRole('dialog').first().waitFor();
      await page.keyboard.type('payday');
      await page.keyboard.press('Enter');
    },
    shows: 'dialog',
  },
  // Wider screens show these beside the list instead.
  ...[
    ['budget-budget-detail', 'budget/budgets', /^groceries/i],
    ['budget-bill-detail', 'budget/bills', /^internet/i],
    ['budget-iou-detail', 'budget/ious', /^priya/i],
  ].map(([name, on, opener]) => ({
    name,
    on,
    sizes: ['tablet', 'phone'],
    open: ({ app, press }) => press(button(app, opener)),
    shows: 'dialog',
  })),
  {
    name: 'transactions-filter',
    on: 'transactions',
    open: ({ app, press }) => press(button(app, /^filter/i)),
    shows: 'menu',
  },
  {
    // Wider screens show the entry beside the list instead.
    name: 'transactions-entry',
    on: 'transactions',
    sizes: ['tablet', 'phone', 'small'],
    open: openEntry,
    shows: 'dialog',
  },
  {
    // A screen no `go` path leads to.
    name: 'settings-editor',
    on: 'settings/app',
    open: ({ app, press }) => press(app.getByRole('link', { name: 'editor' })),
    shows: 'form',
  },
];

/** Done on a screen before its shot, by its path. */
const before = {
  // An entry with several lines, where the list and the entry share the screen.
  transactions: async (demo, size) => {
    if (sizes[size].width >= 1000) await openEntry(demo);
  },
};

/** Pages open at once. */
const MAX_PAGES = 6;

// --- the command line -------------------------------------------------------

const { values: options } = parseArgs({
  options: {
    out: { type: 'string', default: join(shotDir, 'ui') },
    only: { type: 'string' },
    size: { type: 'string' },
    scheme: { type: 'string' },
    cube: { type: 'string', default: '8' },
  },
});

/** The values of a list option, or all of them; an unknown one ends the run. */
function chosen(option, known) {
  const values = options[option]?.split(',') ?? known;
  const unknown = values.filter((value) => !known.includes(value));
  if (unknown.length > 0) {
    console.error(`--${option}: ${unknown.join()} is not ${known.join('|')}`);
    process.exit(2);
  }
  return values;
}

const only = options.only?.split(',');
const wanted = (name) =>
  only === undefined || only.some((prefix) => name.startsWith(prefix));
const jobs = chosen('size', Object.keys(sizes)).flatMap((size) => {
  const shots = [
    ...screens.map((path) => ({ name: path.replace('/', '-'), on: path })),
    ...overlays,
  ].filter((shot) => wanted(shot.name) && (shot.sizes?.includes(size) ?? true));
  return shots.length === 0
    ? []
    : chosen('scheme', schemes).map((scheme) => ({ size, scheme, shots }));
});
if (jobs.length === 0) {
  console.error(`--only: no shot starts with ${options.only}`);
  process.exit(2);
}

// --- the run ----------------------------------------------------------------

/** What the user could swipe or scroll sideways by accident. */
const sideways = (page) =>
  page.evaluate(() => {
    const root = document.querySelector('.allotr-host').shadowRoot;
    return [...root.querySelectorAll('*')]
      .filter(
        (el) =>
          el.scrollWidth > el.clientWidth + 1 &&
          /auto|scroll/.test(getComputedStyle(el).overflowX),
      )
      .map((el) => {
        const name =
          el.getAttribute('aria-label') ?? el.id ?? el.getAttribute('class');
        return `${el.localName} "${name}" by ${el.scrollWidth - el.clientWidth} px`;
      });
  });

const firstLine = (error) => String(error.message ?? error).split('\n')[0];
const outDir = resolve(options.out);
const tally = { shots: 0, warnings: 0, consoleErrors: 0, pageErrors: 0 };

async function closeOverlays({ page, app, settle }) {
  const open = app.locator('[role=dialog], [role=menu]');
  for (let i = 0; i < 4 && (await open.count()) > 0; i++) {
    await page.keyboard.press('Escape');
    await settle();
  }
}

async function capture(browser, { size, scheme, shots }) {
  const label = `${size}-${scheme}`;
  const warn = (text) => {
    tally.warnings++;
    console.log(`WARN  ${text}`);
  };
  const demo = await openDemo(browser, {
    ...sizes[size],
    scheme,
    reducedMotion: true,
    cube: Number(options.cube),
  });
  const { page, context, app, go, settle } = demo;
  let seen = 0;
  let at;
  for (const shot of shots) {
    const file = `${label}-${shot.name}`;
    try {
      if (at !== shot.on) await go(shot.on);
      at = shot.on;
      if (shot.open === undefined) await before[shot.on]?.(demo, size);
      else {
        await shot.open(demo);
        await app.getByRole(shot.shows).first().waitFor();
      }
      await settle();
      if (
        shot.open !== undefined &&
        (await app.getByRole(shot.shows).count()) === 0
      )
        throw new Error('it opened and closed again');
      await page.screenshot({ path: join(outDir, `${file}.png`) });
      tally.shots++;
      for (const found of await sideways(page))
        warn(`${file}: scrolls sideways: ${found}`);
    } catch (error) {
      warn(`${file}: no picture: ${firstLine(error)}`);
      at = undefined;
    }
    for (const line of page.logs.slice(seen)) {
      if (line.startsWith('pageerror')) tally.pageErrors++;
      else if (line.startsWith('error')) tally.consoleErrors++;
      else continue;
      console.log(`ERROR ${file}: ${line}`);
    }
    seen = page.logs.length;
    if (shot.open !== undefined) await closeOverlays(demo);
  }
  await context.close();
}

const started = performance.now();
mkdirSync(outDir, { recursive: true });
const browser = await engines.chromium.launch();
const queue = [...jobs];
await Promise.all(
  Array.from({ length: Math.min(MAX_PAGES, queue.length) }, async () => {
    for (let job = queue.shift(); job !== undefined; job = queue.shift())
      await capture(browser, job);
  }),
);
await browser.close();
const seconds = ((performance.now() - started) / 1000).toFixed(1);
console.log(
  `${tally.shots} pictures in ${seconds} s, ${tally.pageErrors} page errors, ` +
    `${tally.consoleErrors} console errors, ${tally.warnings} warnings\n${outDir}`,
);
process.exit(tally.pageErrors === 0 ? 0 : 1);
