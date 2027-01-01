// What stays put and what shows itself (docs/ui.md §3, §6): the log panel is
// as tall for every type, a pane's scrollbar shows under the mouse and while it
// moves, today's entries say that there is more, a list without times keeps no
// room for them, and a day of the dashboard's calendar opens in Reports. On a
// phone the cycle's figures stand beside its days.
//   node harness/panes.mjs [chromium|webkit]
import './watchdog.mjs';
import { openDemo } from './demo.mjs';
import { engines } from './lib.mjs';

const engine = process.argv[2] ?? 'chromium';
let failures = 0;
function check(name, ok, detail = '') {
  if (!ok) failures++;
  console.log(
    `${ok ? 'PASS' : 'FAIL'} [panes] ${engine}: ${name}${detail ? ` -- ${detail}` : ''}`,
  );
}

const browser = await engines[engine].launch();

async function desktop(width, cube) {
  const at = `${width} px, cube ${cube}`;
  const { page, app, go, press, settle } = await openDemo(browser, {
    width,
    height: 885,
    cube,
    reducedMotion: true,
  });

  await press(app.getByRole('button', { name: 'Log an entry' }).first());
  const dialog = app.getByRole('dialog', { name: 'Log an entry' });
  const tops = [];
  for (const name of ['expense', 'income', 'transfer']) {
    const type = dialog.getByRole('radio', { name });
    await type.click();
    await settle();
    tops.push(Math.round((await type.boundingBox()).y));
  }
  check(
    `${at}: the types stay where they are`,
    tops.every((top) => top === tops[0]),
    tops.join(),
  );
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });

  if (width >= 1100) {
    const entries = app.getByRole('region', { name: 'today’s entries' }).last();
    const bar = entries.locator('xpath=following-sibling::div');
    const more = app.getByText('more below');
    const shown = () =>
      bar.evaluate((el) => getComputedStyle(el).visibility === 'visible');
    await page.mouse.move(2, 2);
    await page.waitForTimeout(1000);
    check(`${at}: a scrollbar is away at rest`, !(await shown()));
    check(`${at}: the entries say there is more`, await more.isVisible());
    await entries.hover({ position: { x: 20, y: 40 } });
    await page.waitForTimeout(200);
    check(`${at}: it shows under the mouse`, await shown());
    await page.mouse.move(2, 2);
    await entries.evaluate((el) => el.scrollTo(0, el.scrollHeight));
    await page.waitForTimeout(100);
    check(`${at}: it shows while the pane moves`, await shown());
    check(`${at}: at the end nothing more is said`, !(await more.isVisible()));

    await press(app.getByRole('link', { name: /October 17/ }));
    await settle();
    check(
      `${at}: a day of the calendar opens in Reports`,
      (await app.getByRole('heading', { name: 'oct 17' }).count()) === 1,
    );
  }

  await go('transactions');
  const indent = () =>
    app.locator('main [data-entry]').evaluateAll((rows) => {
      const left = (el) => el.getBoundingClientRect().left;
      return Math.max(
        ...rows.map((r) => left(r.querySelector('svg')) - left(r)),
      );
    });
  const timed = await indent();
  if (width >= 1000) {
    await press(app.getByRole('radio', { name: 'transfer' }).first());
    await settle();
    const bare = await indent();
    check(
      `${at}: no room is kept for times when there are none`,
      bare <= 2 * cube + 1 && timed > bare,
      `${timed} -> ${bare}`,
    );
  }
  const errors = page.logs.filter((l) => /^(pageerror|error)/.test(l));
  check(`${at}: no console errors`, errors.length === 0, errors[0]);
  await page.context().close();
}

/** With a figure more, for what is spread, it must still fit. */
async function phone(width, cube) {
  const at = `phone ${width} px, cube ${cube}`;
  const { page, app, press, settle } = await openDemo(browser, {
    width,
    height: 874,
    cube,
    touch: true,
    reducedMotion: true,
    currency: 'THB',
  });
  await press(app.getByRole('button', { name: 'Log an entry' }).first());
  const dialog = app.getByRole('dialog', { name: 'Log an entry' });
  await dialog.waitFor();
  await page.keyboard.type('60');
  await press(dialog.getByRole('option', { name: 'Groceries' }));
  await press(dialog.getByRole('button', { name: 'options' }));
  await press(dialog.getByRole('button', { name: 'spread to payday' }));
  await settle();
  const submit = dialog.locator('button[type=submit]');
  await submit.tap();
  await page.waitForTimeout(300);
  if (await submit.isVisible()) await submit.tap();
  await dialog.waitFor({ state: 'detached' });
  await settle();
  const tile = app.getByRole('region', { name: 'this cycle' }).first();
  const plot = await tile.getByRole('img').boundingBox();
  const figures = await tile.locator('dl').evaluate((dl) => {
    const { x, y } = dl.getBoundingClientRect();
    const right = Math.max(
      ...[...dl.querySelectorAll('dd')].map((dd) => {
        const range = document.createRange();
        range.selectNodeContents(dd);
        return range.getBoundingClientRect().right;
      }),
    );
    return { x, y, right, text: dl.textContent };
  });
  check(
    `${at}: the figures stand beside the days and fit`,
    figures.text.includes('spread') &&
      figures.x >= plot.x + plot.width &&
      figures.right <= width,
    `plot ends ${plot.x + plot.width}, figures ${figures.x}-${figures.right}`,
  );
  if (process.env.SHOT !== undefined)
    await tile.screenshot({ path: `${process.env.SHOT}-${width}-${cube}.png` });
  await page.context().close();
}

await Promise.all([
  desktop(1440, 8),
  desktop(1176, 7),
  desktop(820, 8),
  phone(402, 7),
  phone(402, 8),
]);
await browser.close();
process.exit(failures === 0 ? 0 : 1);
