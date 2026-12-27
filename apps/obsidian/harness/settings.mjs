// Settings, App (docs/ui.md §6): what is chosen for this device paints the
// whole view at once and is still there after a reload.
import './watchdog.mjs';
import { openDemo } from './demo.mjs';
import { engines, startPlugin } from './lib.mjs';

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
const choose = async (group, name) => {
  await press(
    app
      .getByRole('radiogroup', { name: group })
      .getByRole('radio', { name, exact: true }),
  );
  await settle();
};
const mode = (name) => choose('mode', name);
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

// --- the cube size sets every measure at once, overlays included
/** One cube in px, as an element under the wrapper measures it. */
const cube = (selector) =>
  app
    .locator(selector)
    .first()
    .evaluate((el) => {
      const probe = el.appendChild(document.createElement('i'));
      probe.style.cssText = 'position:absolute;width:calc(var(--u) * 100)';
      const { width } = probe.getBoundingClientRect();
      probe.remove();
      return width / 100;
    });
const cubes = {};
for (const size of ['7', '9']) {
  await choose('cube size', size);
  await press(
    app.getByRole('button', { name: /^Account to log into/ }).first(),
  );
  await settle();
  cubes[size] = [await cube('[data-slot=nav]'), await cube('[role=menu]')];
  await page.keyboard.press('Escape');
  await settle();
}
check(
  'the cube size applies at once, in an open menu too',
  cubes['7'].every((px) => px === 7) && cubes['9'].every((px) => px === 9),
  JSON.stringify(cubes),
);

// --- a theme of the other scheme fills its own slot, and the choice is instant
const theme = (name) => app.getByRole('button', { name, exact: true });
const canvas = () =>
  app
    .locator('[data-slot=nav] a')
    .first()
    .evaluate((el) => getComputedStyle(el).backgroundColor);
await mode('dark');
const wasDark = await canvas();
await press(theme('Tokyo Night light').or(theme('Tokyo Night Day light')));
await settle();
const stillDark = await canvas();
await press(theme('Catppuccin Mocha dark'));
await settle();
const mocha = await canvas();
await mode('light');
check(
  'a theme takes the slot of its scheme and shows at once',
  wasDark === stillDark && mocha !== wasDark && (await canvas()) !== mocha,
  [wasDark, stillDark, mocha].join(' | '),
);
await mode('dark');

// --- an own theme: made, exported, changed, imported, and a broken file
await press(app.getByRole('link', { name: 'editor' }));
await settle();
await press(app.getByRole('button', { name: 'save', exact: true }));
check(
  'a theme with no name is refused with the reason',
  (await app.getByRole('alert').innerText()) ===
    'Give the theme a name of at most 40 characters.',
);
const longName = 'Harbour lights over the long wooden pier';
await app.getByRole('textbox', { name: 'Name', exact: true }).fill(longName);
await press(app.getByRole('button', { name: 'save and use' }));
await settle();
const own = theme(`${longName} light`);
check(
  'a new theme is listed and in use',
  (await own.getAttribute('aria-pressed')) === 'true',
);
const [file] = await Promise.all([
  page.waitForEvent('download'),
  press(app.getByRole('button', { name: `Download ${longName}` })),
]);
const bytes = async (download) => {
  const parts = [];
  for await (const part of await download.createReadStream()) parts.push(part);
  return Buffer.concat(parts);
};
const exported = await bytes(file);
const upload = async (name, buffer) => {
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    press(app.getByRole('button', { name: 'import', exact: true })),
  ]);
  await chooser.setFiles({ name, mimeType: 'application/json', buffer });
  await page.waitForTimeout(200);
  await settle();
};
await upload('broken.json', Buffer.from('{"format":'));
const refused = await app.getByTestId('import-problems').innerText();
check('a broken theme file is refused by name', /broken\.json/.test(refused));
await upload('pier.json', exported);
const field = app.getByRole('textbox', { name: 'Name', exact: true });
check(
  'an exported theme opens in the editor when imported',
  (await field.inputValue()) === longName,
);
await field.fill('Pier');
await press(app.getByRole('button', { name: 'save', exact: true }));
await settle();
check(
  'the import is saved beside the first',
  (await theme('Pier light').count()) === 1 && (await own.count()) === 1,
);

// --- all of it is still there after a reload, before the first paint
await choose('density', 'touch');
await choose('motion', 'reduced');
await page.waitForTimeout(2500); // the debounced save of the ledger file
await page.reload();
await startPlugin(page);
await page.evaluate(() => {
  window.painted = [];
  const watch = () => {
    const wrapper = document
      .querySelector('.allotr-host')
      ?.shadowRoot?.querySelector('.ar');
    if (wrapper?.firstElementChild) {
      const { cube, density, motion, theme } = wrapper.dataset;
      const seen = JSON.stringify({ cube, density, motion, theme });
      if (window.painted.at(-1) !== seen) window.painted.push(seen);
    }
    requestAnimationFrame(watch);
  };
  watch();
  window.harness.clickRibbon();
});
await app.locator('[data-slot=summary]').waitFor();
await settle();
const painted = await page.evaluate(() => window.painted);
check(
  'a reload keeps the choices and paints them from the first frame',
  painted.length === 1 &&
    painted[0] ===
      JSON.stringify({
        cube: '9',
        density: 'comfortable',
        motion: 'reduced',
        theme: 'dark',
      }),
  painted.join(' then '),
);
await go('settings/app');
check(
  'and the themes',
  (await theme('Catppuccin Mocha dark').getAttribute('aria-pressed')) ===
    'true' && (await own.count()) === 1,
);

// --- the exports are files, and a backup fills an empty ledger mid-setup
await go('settings/data');
const files = [];
for (const name of [/JSON/, /CSV/, /Beancount/]) {
  const [saved] = await Promise.all([
    page.waitForEvent('download'),
    press(app.getByRole('button', { name })),
  ]);
  files.push([saved.suggestedFilename(), await bytes(saved)]);
}
check(
  'every export format downloads',
  files.map(([name]) => name.split('.')[1]).join() === 'json,csv,beancount' &&
    files.every(([, content]) => content.length > 1000),
  files.map(([name, content]) => `${name} ${content.length}`).join(' | '),
);
const fresh = await openDemo(browser, { seed: false, reducedMotion: true });
await fresh.press(fresh.app.getByRole('button', { name: 'Continue' }));
await fresh.settle();
await fresh.go('settings/data');
const [backup] = await Promise.all([
  fresh.page.waitForEvent('filechooser'),
  fresh.press(fresh.app.getByRole('button', { name: 'choose file' })),
]);
await backup.setFiles({
  name: 'backup.json',
  mimeType: 'application/json',
  buffer: files[0][1],
});
await fresh.press(fresh.app.getByRole('button', { name: 'Import' }));
await fresh.press(fresh.app.getByRole('button', { name: 'Done' }));
await fresh.settle();
await fresh.go('dashboard');
check(
  'an import during setup ends it',
  (await fresh.app.getByText(/Step \d of 5/).count()) === 0 &&
    (await fresh.app.getByText('Everyday').count()) > 0,
);
await fresh.context.close();

// --- a phone at every size: 16 px inputs, or iOS zooms; 24 px targets
for (const size of [7, 8, 9]) {
  const phone = await openDemo(browser, {
    width: 360,
    height: 740,
    touch: true,
    reducedMotion: true,
    cube: size,
  });
  for (const path of ['settings/app', 'settings/categories']) {
    await phone.go(path);
    const small = await phone.app.evaluate((root) => ({
      inputs: [...root.querySelectorAll('input:not([type=radio])')]
        .filter((el) => el.checkVisibility() && el.type !== 'checkbox')
        .map((el) => parseFloat(getComputedStyle(el).fontSize))
        .filter((px) => px < 16),
      targets: [...root.querySelectorAll('button, a')]
        .filter((el) => el.checkVisibility() && el.offsetWidth > 1)
        .filter((el) => el.offsetHeight < 24 || el.offsetWidth < 24)
        .map((el) => el.getAttribute('aria-label') ?? el.textContent),
    }));
    check(
      `phone, cube ${size}, ${path}: inputs and targets are large enough`,
      small.inputs.length === 0 && small.targets.length === 0,
      JSON.stringify(small),
    );
  }
  await phone.context.close();
}

const errors = page.logs.filter((l) => /^(pageerror|error)/.test(l));
check('no console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
process.exit(failures === 0 ? 0 : 1);
