// The log panel on an iPhone (docs/ui.md §3): with the on-screen keyboard up,
// the amount, categories, accounts and button are all in view.
//   node harness/quick-log.mjs [webkit|chromium]
import './watchdog.mjs';
import { openDemo } from './demo.mjs';
import { engines } from './lib.mjs';

const engine = process.argv[2] ?? 'webkit';
let failures = 0;
function check(name, ok, detail = '') {
  if (!ok) failures++;
  console.log(
    `${ok ? 'PASS' : 'FAIL'} [quick-log] ${engine}: ${name}${detail ? ` -- ${detail}` : ''}`,
  );
}

/** What an iPhone 17 leaves the app over its keyboards, in px. */
const ROOM = { numbers: 406, letters: 380 };

/** Puts a keyboard up that leaves the panel `room` px; 0 takes it away. */
const keyboard = async (page, room) => {
  await page.evaluate((left) => {
    const host = document.querySelector('.allotr-host');
    const { top } = host.getBoundingClientRect();
    Object.defineProperty(window.visualViewport, 'height', {
      configurable: true,
      get: () => (left === 0 ? window.innerHeight : top + left),
    });
    window.visualViewport.dispatchEvent(new Event('resize'));
  }, room);
  await page.waitForTimeout(150);
};

/** What of the panel is not wholly in view, and whether an amount is cut. */
const hidden = (dialog) =>
  dialog.evaluate((el) => {
    const foot = el.querySelector('button[type=submit]').parentElement;
    const top = el.getBoundingClientRect().top;
    const line = foot.getBoundingClientRect().top;
    const parts = {
      amount: 'input[name=amount]',
      note: '[role=combobox]',
      category: '[role=option], [data-more-categories]',
      account:
        '[data-log-part=accounts] label:has(input), [data-log-part=accounts] button',
      switches: '[data-log-part=switches] > *',
    };
    const out = Object.entries(parts).flatMap(([name, selector]) => {
      const found = [...el.querySelectorAll(selector)].map((part) =>
        part.getBoundingClientRect(),
      );
      if (found.length === 0) return [`no ${name}`];
      const worst = Math.max(...found.map((box) => box.bottom)) - line;
      return found.some((box) => box.top < top - 0.6) || worst > 0.6
        ? [`${name} by ${Math.round(worst)} px`]
        : [];
    });
    const cut = [...el.querySelectorAll('[data-log-part=accounts] span')]
      .filter(
        (span) =>
          /^[−฿\d,.]+$/.test(span.textContent) &&
          span.scrollWidth > span.parentElement.clientWidth,
      )
      .map((span) => `cut ${span.textContent}`);
    return [...out, ...cut];
  });

const browser = await engines[engine].launch();
await Promise.all(
  [7, 8, 9].map(async (cube) => {
    const { page, app, press, settle } = await openDemo(browser, {
      width: 402,
      height: 874,
      touch: true,
      reducedMotion: true,
      currency: 'THB',
      cube,
    });
    const at = `cube ${cube}`;

    // The tab bar makes room for typing.
    const nav = app.locator('[data-slot=nav]');
    const line = app.getByRole('textbox', { name: 'Command line' });
    await line.tap();
    const typing = await nav.isVisible();
    // Its return must not move a button from under the finger that is on it.
    await app.getByRole('button', { name: 'Commands' }).tap();
    await app.getByRole('dialog').waitFor();
    await page.keyboard.press('Escape');
    await app.getByRole('dialog').waitFor({ state: 'detached' });
    await line.blur();
    await nav.waitFor();
    check(`${at}: the tab bar is away while a line is typed`, !typing);

    await press(app.getByRole('button', { name: 'Log an entry' }));
    const dialog = app.getByRole('dialog', { name: 'Log an entry' });
    await dialog.waitFor();
    await settle();
    // The largest cube has no room for every row over the letters.
    const rooms = Object.entries(ROOM).filter(
      ([name]) => cube < 9 || name === 'numbers',
    );
    const all = async (what) => {
      for (const [name, room] of rooms) {
        await keyboard(page, room);
        let out = await hidden(dialog);
        // The panel measures its new height first; a busy computer is slow.
        for (let tries = 0; out.length > 0 && tries < 10; tries++) {
          await page.waitForTimeout(100);
          out = await hidden(dialog);
        }
        check(
          `${at}: ${what}: everything is in view over the ${name}`,
          out.length === 0,
          out.join('; '),
        );
      }
    };
    await all('empty');

    const submit = dialog.locator('button[type=submit]');
    const fill = () =>
      submit.evaluate((el) => getComputedStyle(el).backgroundColor);
    const amount = dialog.locator('input[name=amount]');
    const focused = () =>
      amount.evaluate((el) => el.getRootNode().activeElement === el);
    await page.keyboard.type('49');
    const waiting = await fill();
    await dialog.getByRole('option', { name: 'Groceries' }).tap();
    await settle();
    check(
      `${at}: a category leaves the keyboard up and lights the button`,
      (await focused()) && waiting !== (await fill()),
    );
    await all('filled in');

    // Off the field, which is what puts the keyboard away.
    await dialog.getByRole('button', { name: 'options' }).tap();
    await dialog.getByRole('button', { name: 'split with people' }).waitFor();
    await page.waitForTimeout(50);
    check(`${at}: options take the focus off the amount`, !(await focused()));

    await dialog.getByRole('button', { name: 'more…' }).tap();
    await dialog.getByRole('button', { name: 'Health' }).tap();
    await settle();
    check(
      `${at}: a category from the whole list is chosen and shown`,
      (await dialog
        .getByRole('option', { name: 'Health' })
        .getAttribute('aria-checked')) === 'true',
    );
    await submit.tap();
    // Money set aside is asked about once more.
    const anyway = dialog.getByRole('button', { name: 'log anyway' });
    await Promise.race([
      anyway.waitFor(),
      dialog.waitFor({ state: 'detached' }),
    ]);
    if (await anyway.isVisible()) await anyway.tap();
    await dialog.waitFor({ state: 'detached' });
    await app.getByRole('button', { name: 'undo' }).first().waitFor();

    await press(app.getByRole('button', { name: 'Log an entry' }));
    await dialog.waitFor();
    await dialog.getByRole('radio', { name: 'transfer' }).tap();
    await settle();
    await all('transfer');

    const errors = page.logs.filter((l) => /^(pageerror|error)/.test(l));
    check(
      `${at}: no console errors`,
      errors.length === 0,
      errors.slice(0, 3).join(' | '),
    );
  }),
);
await browser.close();
process.exit(failures === 0 ? 0 : 1);
