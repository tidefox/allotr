// Amounts, dates and buttons are whole and columns line up (docs/ui.md §4) in
// WebKit, the engine of Obsidian on an iPhone. It measures type differently
// from Chromium, so a column can fit in one and cut its text in the other.
//   node harness/columns.mjs [webkit|chromium]
import './watchdog.mjs';
import { openDemo } from './demo.mjs';
import { engines } from './lib.mjs';

const engine = process.argv[2] ?? 'webkit';
let failures = 0;
function check(name, ok, detail = '') {
  if (!ok) failures++;
  console.log(
    `${ok ? 'PASS' : 'FAIL'} [columns] ${engine}: ${name}${detail ? ` -- ${detail}` : ''}`,
  );
}

const screens = [
  'dashboard',
  'accounts',
  'transactions',
  'budget/budgets',
  'budget/pools',
  'budget/bills',
  'budget/goals',
  'budget/ious',
  'reports/summary',
  'reports/trends',
  'reports/plan',
  'reports/cycles',
];

/** Amounts, dates and button labels that something clips. A name may be. */
const cut = (app) =>
  app.evaluate((frame) => {
    const whole =
      /^[-−+↔ ]*[฿$][\d,.]+k?$|^[a-z]{3} \d{1,2}$|^\d{1,2}:\d{2}$|^\d+%$/;
    const walker = document.createTreeWalker(frame, NodeFilter.SHOW_TEXT);
    const found = [];
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const text = node.data.trim();
      const inButton = node.parentElement.closest('button') !== null;
      if (text === '' || !(whole.test(text) || inButton)) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const box = range.getBoundingClientRect();
      if (box.width === 0) continue;
      for (let el = node.parentElement; el !== frame; el = el.parentElement) {
        const clip = el.getBoundingClientRect();
        // For screen readers only.
        if (clip.width <= 1) break;
        if (getComputedStyle(el).overflowX === 'visible') continue;
        if (box.left < clip.left - 0.6 || box.right > clip.right + 0.6) {
          found.push(text);
          break;
        }
      }
    }
    return found;
  });

/** The left edges of the account list's small charts. */
const chartEdges = (app) =>
  app
    .locator('main [role=img][aria-label$="balance over 30 days"]')
    .evaluateAll((charts) => [
      ...new Set(
        charts.map((el) => Math.round(el.getBoundingClientRect().left)),
      ),
    ]);

const browser = await engines[engine].launch();
// 7 is the smallest cube, and an odd one; 8 is the default.
await Promise.all(
  [7, 8].map(async (cube) => {
    const { page, app, go, press, settle } = await openDemo(browser, {
      width: 402,
      height: 874,
      touch: true,
      reducedMotion: true,
      currency: 'THB',
      cube,
    });
    const found = [];
    const look = async (where) => {
      found.push(...(await cut(app)).map((text) => `${where}: ${text}`));
    };
    for (const screen of screens) {
      await go(screen);
      await look(screen);
      if (screen === 'accounts') {
        const edges = await chartEdges(app);
        check(
          `cube ${cube}: the accounts' charts start in one line`,
          edges.length === 1,
          edges.join(),
        );
      }
    }
    for (const [screen, row] of [
      ['accounts', 'Everyday'],
      ['budget/budgets', 'Groceries'],
    ]) {
      await go(screen);
      await press(app.locator('main').getByText(row, { exact: true }).first());
      await app.getByRole('dialog').waitFor();
      await settle();
      await look(`${screen} › ${row}`);
      await page.keyboard.press('Escape');
      await app.getByRole('dialog').waitFor({ state: 'detached' });
    }
    check(
      `cube ${cube}: no amount, date or button is cut`,
      found.length === 0,
      [...new Set(found)].join('; '),
    );
    const errors = page.logs.filter((l) => /^(pageerror|error)/.test(l));
    check(
      `cube ${cube}: no console errors`,
      errors.length === 0,
      errors.slice(0, 3).join(' | '),
    );
  }),
);
await browser.close();
process.exit(failures === 0 ? 0 : 1);
