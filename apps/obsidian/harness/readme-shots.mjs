// Retakes the README's pictures (docs/images) from the built plugin with the
// demo ledger (demo.mjs). Build first: `pnpm build`.
//   node harness/readme-shots.mjs
import './watchdog.mjs';
import { join, resolve } from 'node:path';
import { openDemo } from './demo.mjs';
import { engines } from './lib.mjs';

const out = resolve(import.meta.dirname, '../../../docs/images');

// The test page's own button above the app, and the stand-in for Obsidian's
// floating bar on a phone, are left out of the picture.
const pageBar = 29;
const phoneBar = 72;

const desktop = { width: 1440, height: 900 + pageBar, scheme: 'dark' };
const phone = { width: 390, height: 780, touch: true };

const logDinner = async ({ app, press, page }) => {
  await press(app.getByRole('button', { name: 'Log an entry' }).first());
  await app.getByRole('dialog', { name: 'Log an entry' }).waitFor();
  await page.keyboard.type('42.80Lucky');
  await press(app.getByRole('option', { name: /Lucky Noodle/ }));
  await app.getByText('takes').waitFor();
};

const pictures = [
  { name: 'dashboard-desktop', on: 'dashboard', view: desktop },
  { name: 'log-desktop', on: 'dashboard', view: desktop, open: logDinner },
  { name: 'budget-desktop', on: 'budget/budgets', view: desktop },
  { name: 'reports-desktop', on: 'reports/summary', view: desktop },
  {
    name: 'dashboard-phone',
    on: 'dashboard',
    view: { ...phone, scheme: 'light' },
  },
  {
    name: 'log-phone',
    on: 'dashboard',
    view: { ...phone, scheme: 'dark' },
    open: logDinner,
  },
];

const browser = await engines.chromium.launch();
const sharp = {
  newContext: (options) =>
    browser.newContext({ ...options, deviceScaleFactor: 2 }),
};
for (const { name, on, view, open } of pictures) {
  const demo = await openDemo(sharp, view);
  await demo.page.addStyleTag({
    content: '.mobile-navbar { box-shadow: none !important; }',
  });
  await demo.go(on);
  await open?.(demo);
  await demo.settle();
  await demo.page.screenshot({
    path: join(out, `${name}.png`),
    clip: {
      x: 0,
      y: pageBar,
      width: view.width,
      height: view.height - pageBar - (view.touch ? phoneBar : 0),
    },
  });
  await demo.page.context().close();
  console.log(name);
}
await browser.close();
