// Spending spread to payday (ADR 0054): a category says so in Settings, the
// log panel shows what it does to each day left, and today is left alone.
//   node harness/spread.mjs [folder for pictures]
import { join } from 'node:path';
import './watchdog.mjs';
import { openDemo } from './demo.mjs';
import { engines } from './lib.mjs';

const pictures = process.argv[2];
let failures = 0;

const browser = await engines.chromium.launch();
await Promise.all(
  [
    ['desktop', {}],
    ['phone', { width: 402, height: 874, touch: true }],
  ].map(async ([size, options]) => {
    const check = (name, ok, detail = '') => {
      if (!ok) failures++;
      console.log(
        `${ok ? 'PASS' : 'FAIL'} [spread] ${size}: ${name}${detail ? ` -- ${detail}` : ''}`,
      );
    };
    const { page, app, go, press, settle } = await openDemo(browser, {
      ...options,
      reducedMotion: true,
    });
    const shot = async (name) => {
      if (pictures === undefined) return;
      await page.screenshot({ path: join(pictures, `${size}-${name}.png`) });
    };
    const today = () =>
      page.evaluate(async () => {
        const runtime = await window.plugin.getRuntime();
        const response = await runtime.fetch('/v1/today', {
          headers: { 'x-allotr-client': 'web' },
        });
        return response.json();
      });
    const dialog = app.getByRole('dialog', { name: 'Log an entry' });
    const open = async (amount, category) => {
      await press(app.getByRole('button', { name: 'Log an entry' }).first());
      await dialog.waitFor();
      await page.keyboard.type(amount);
      // A phone has the likely ones at hand and the rest behind "more…".
      await press(
        dialog.getByRole('button', { name: /^(more…|category)$/ }).first(),
      );
      await press(
        dialog
          .getByRole('button')
          .filter({ hasText: new RegExp(`^${category}`) }),
      );
      await settle();
      const more = dialog.getByRole('button', { name: 'options' });
      if (await more.isVisible()) await press(more);
      await settle();
    };
    const toggle = dialog.getByRole('button', { name: 'spread to payday' });
    const effect = dialog.getByText(/ a day, [-−].* for \d+d$/);

    const save = async () => {
      await press(dialog.locator('button[type=submit]'));
      const anyway = dialog.getByRole('button', { name: 'log anyway' });
      await Promise.race([
        anyway.waitFor(),
        dialog.waitFor({ state: 'detached' }),
      ]);
      if (await anyway.isVisible()) await press(anyway);
      await dialog.waitFor({ state: 'detached' });
    };

    // --- by hand, on one entry
    const before = await today();
    await open('90', 'Shopping');
    check('nothing is spread unasked', !(await effect.isVisible()));
    await press(toggle);
    await effect.waitFor();
    await settle();
    await shot('panel');
    await save();
    await settle();
    const after = await today();
    check(
      'it lowers the daily number, not what was spent today',
      after.spentToday.amountMinor === before.spentToday.amountMinor &&
        after.spreadToday.amountMinor > 0 &&
        after.todayAllowance.amountMinor < before.todayAllowance.amountMinor,
      JSON.stringify([before.todayAllowance, after.todayAllowance]),
    );
    await go('dashboard');
    await shot('dashboard');

    // --- by category, for what is logged from then on
    await go('settings/categories');
    await press(app.getByRole('button', { name: 'Actions for Shopping' }));
    await press(app.getByRole('menuitem', { name: 'Daily number' }));
    const sheet = app.getByRole('dialog', { name: 'How Shopping counts' });
    await sheet.waitFor();
    await press(sheet.getByRole('radio', { name: 'Every day to payday' }));
    await settle();
    await shot('sheet');
    await press(sheet.getByRole('button', { name: 'Save' }));
    await sheet.waitFor({ state: 'detached' });
    await settle();
    const followed = await today();
    check(
      'what is already logged there follows it',
      followed.cycleSpread.amountMinor > after.cycleSpread.amountMinor &&
        followed.paceSpent.amountMinor < after.paceSpent.amountMinor,
      JSON.stringify([after.cycleSpread, followed.cycleSpread]),
    );
    await shot('categories');
    await open('40', 'Shopping');
    await effect.waitFor();
    check('a category set to spread does so by itself', true);
    await press(toggle);
    await effect.waitFor({ state: 'detached' });
    check('the switch counts one entry against today after all', true);

    // --- far over the pace
    await save();
    await go('dashboard');
    check(
      'nothing to catch up on under the pace',
      !(await app.getByText(/back on pace by/).isVisible()),
    );
    // What has no room wraps out of the clipped line, so being there is not
    // being seen.
    const seen = await app
      .locator('[data-slot=summary] a')
      .first()
      .evaluate((card) => {
        const change = [...card.querySelectorAll('span')]
          .reverse()
          .find((span) => /^[↑↓] /.test(span.textContent));
        if (change === undefined) return 'not there';
        const line = change.parentElement.parentElement;
        return change.getBoundingClientRect().bottom <=
          line.getBoundingClientRect().bottom + 1
          ? 'seen'
          : 'cut';
      });
    check('left today shows the change since yesterday', seen === 'seen', seen);
    await open('600', 'Travel');
    await save();
    await go('dashboard');
    // So late in the cycle the daily number is all the catching up there is.
    await app
      .getByText('your daily number gets you back on pace by payday')
      .scrollIntoViewIfNeeded();
    await shot('catch-up');
    check('over the pace, it says how to get back on it', true);

    const errors = page.logs.filter((l) => /^(pageerror|error)/.test(l));
    check(
      'no console errors',
      errors.length === 0,
      errors.slice(0, 3).join(' | '),
    );
  }),
);
await browser.close();
process.exit(failures === 0 ? 0 : 1);
