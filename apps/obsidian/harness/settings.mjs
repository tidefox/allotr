// Settings, App (docs/ui.md §6): what is chosen for this device paints the
// whole view at once and is still there after a reload.
import './watchdog.mjs';
import { openDemo } from './demo.mjs';
import { engines } from './lib.mjs';

let failures = 0;
function check(name, ok, detail = '') {
  if (!ok) failures++;
  console.log(
    `${ok ? 'PASS' : 'FAIL'} [settings] ${name}${detail ? ` -- ${detail}` : ''}`,
  );
}

const browser = await engines.chromium.launch();
const { page, app, go, press, settle } = await openDemo(browser, {
  scheme: 'dark',
  reducedMotion: true,
});
await go('settings/app');

// --- the accent swatches are those of the theme on screen
const swatches = () =>
  app
    .getByRole('radiogroup', { name: 'accent' })
    .locator('span[style*=background]')
    .evaluateAll((els) =>
      els.map((el) => getComputedStyle(el).backgroundColor).join(' '),
    );
const mode = async (name) => {
  await press(
    app
      .getByRole('radiogroup', { name: 'mode' })
      .getByRole('radio', { name, exact: true }),
  );
  await settle();
};
const onSystem = await swatches();
await mode('dark');
const onDark = await swatches();
await mode('light');
const onLight = await swatches();
check(
  'on "system" the accent swatches follow the dark device',
  onSystem === onDark && onDark !== onLight,
  `system ${onSystem} | dark ${onDark}`,
);

const errors = page.logs.filter((l) => /^(pageerror|error)/.test(l));
check('no console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
process.exit(failures === 0 ? 0 : 1);
