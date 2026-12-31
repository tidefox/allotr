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
const phone = { width: 390, height: 780, touch: true, scheme: 'dark' };
const preview = { width: 1280, height: 800 + pageBar, density: 1 };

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
    view: phone,
  },
  {
    name: 'log-phone',
    on: 'dashboard',
    view: phone,
    open: logDinner,
  },
  ...[
    'catppuccin-mocha',
    'tokyo-night-night',
    'gruvbox-dark',
    'nord',
    'rose-pine',
    'dracula',
    'solarized-dark',
    'nightfox',
  ].map((id) => ({
    name: `theme-${id}`,
    on: 'dashboard',
    view: { ...preview, scheme: 'dark', theme: { dark: id } },
  })),
  {
    name: 'theme-graphitefox-light',
    on: 'dashboard',
    view: { ...preview, scheme: 'light' },
  },
];

const browser = await engines.chromium.launch();
for (const { name, on, view, open } of pictures) {
  const { density = 2, ...options } = view;
  const scaled = {
    newContext: (context) =>
      browser.newContext({ ...context, deviceScaleFactor: density }),
  };
  const demo = await openDemo(scaled, options);
  await demo.page.addStyleTag({
    content: '.mobile-navbar { box-shadow: none !important; }',
  });
  await demo.go(on);
  await open?.(demo);
  // Off the app, so that nothing in it is drawn as hovered.
  if (!view.touch) await demo.page.mouse.move(0, 0);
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
