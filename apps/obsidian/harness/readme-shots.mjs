// Retakes the README's pictures (docs/images) from the built plugin with the
// demo ledger (demo.mjs). Build first: `pnpm build`.
//   node harness/readme-shots.mjs
import './watchdog.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { openDemo } from './demo.mjs';
import { engines } from './lib.mjs';

const out = resolve(import.meta.dirname, '../../../docs/images');

// The test page's own button above the app, and the stand-in for Obsidian's
// floating bar on a phone, are left out of the picture.
const pageBar = 29;
const phoneBar = 72;

/**
 * Pictures of Obsidian's own window with nothing where the app goes
 * (harness/frames). `app` is that hole in the picture's pixels; the view has
 * its size, so nothing is scaled. Desktop has Obsidian's status bar over the
 * app's corner.
 */
const frames = {
  desktop: {
    app: { x: 88, y: 157, width: 3300, height: 1959 },
    statusBar: { width: 227.5, height: 25 },
  },
  phone: { app: { x: 0, y: 342, width: 1206, height: 2022 } },
};
const desktop = {
  frame: 'desktop',
  width: 1650,
  height: 980 + pageBar,
  scheme: 'dark',
};
const phone = {
  frame: 'phone',
  width: 402,
  height: 674 + pageBar + phoneBar,
  touch: true,
  scheme: 'dark',
  density: 3,
};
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

const dataUrl = (png) => `data:image/png;base64,${png.toString('base64')}`;

/** The app's picture in the hole of a frame, and the frame over it. */
async function framed(browser, name, picture) {
  const frame = readFileSync(
    join(import.meta.dirname, 'frames', `${name}.png`),
  );
  const page = await browser.newPage();
  const png = await page.evaluate(
    async ({ frame, picture, app }) => {
      const load = async (src) => {
        const image = new Image();
        image.src = src;
        await image.decode();
        return image;
      };
      const [window, view] = await Promise.all([load(frame), load(picture)]);
      // Half a point at the bottom edge at most; more means the wrong size.
      if (view.width !== app.width || view.height - app.height > 1)
        throw new Error(`the app is ${view.width} × ${view.height}`);
      const canvas = document.createElement('canvas');
      canvas.width = window.width;
      canvas.height = window.height;
      const context = canvas.getContext('2d');
      const { x, y, width, height } = app;
      context.drawImage(view, 0, 0, width, height, x, y, width, height);
      // The window's round corner, which Obsidian's status bar has.
      context.drawImage(window, 0, 0);
      return canvas.toDataURL('image/png').split(',')[1];
    },
    { frame: dataUrl(frame), picture: dataUrl(picture), ...frames[name] },
  );
  await page.close();
  return Buffer.from(png, 'base64');
}

const browser = await engines.chromium.launch();
for (const { name, on, view, open } of pictures) {
  const { density = 2, frame, ...options } = view;
  const scaled = {
    newContext: (context) =>
      browser.newContext({ ...context, deviceScaleFactor: density }),
  };
  const demo = await openDemo(scaled, options);
  await demo.page.addStyleTag({
    content: '.mobile-navbar { box-shadow: none !important; }',
  });
  const { statusBar } = frames[frame] ?? {};
  // The app keeps clear of this; the picture has the real one.
  if (statusBar !== undefined)
    await demo.page.evaluate(({ width, height }) => {
      const bar = document.createElement('div');
      bar.className = 'status-bar';
      bar.style.cssText = `position: fixed; right: 0; bottom: 0; width: ${width}px; height: ${height}px; visibility: hidden`;
      document.body.append(bar);
    }, statusBar);
  await demo.go(on);
  await open?.(demo);
  // Off the app, so that nothing in it is drawn as hovered.
  if (!view.touch) await demo.page.mouse.move(0, 0);
  await demo.settle();
  const picture = await demo.page.screenshot({
    clip: {
      x: 0,
      y: pageBar,
      width: view.width,
      height: view.height - pageBar - (view.touch ? phoneBar : 0),
    },
  });
  await demo.page.context().close();
  writeFileSync(
    join(out, `${name}.png`),
    frame === undefined ? picture : await framed(browser, frame, picture),
  );
  console.log(name);
}
await browser.close();
