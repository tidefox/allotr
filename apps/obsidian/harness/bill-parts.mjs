// Paying a bill in parts, and two bills with one entry, at a desktop width
// and on a phone (made-up ledger).
//   node harness/bill-parts.mjs
// ALLOTR_SHOTS=<dir> also writes a screenshot of each step there.
import './watchdog.mjs';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { openDemo } from './demo.mjs';
import { engines } from './lib.mjs';

const shots = process.env.ALLOTR_SHOTS;
if (shots !== undefined) mkdirSync(shots, { recursive: true });

let failures = 0;
function check(size, name, ok, detail = '') {
  if (!ok) failures++;
  console.log(
    `${ok ? 'PASS' : 'FAIL'} [bill parts ${size}] ${name}${detail ? ` -- ${detail}` : ''}`,
  );
}

/** What in the sheet or the screen could be swiped sideways. */
const sideways = (page) =>
  page.evaluate(() =>
    [...document.querySelector('.allotr-host').shadowRoot.querySelectorAll('*')]
      .filter(
        (el) =>
          el.scrollWidth > el.clientWidth + 1 &&
          ['auto', 'scroll'].includes(getComputedStyle(el).overflowX),
      )
      .map((el) => `${el.tagName} ${el.className}`.slice(0, 80)),
  );

const api = (page, path) =>
  page.evaluate(async (path) => {
    const runtime = await window.plugin.getRuntime();
    const response = await runtime.fetch(path, {
      headers: { 'x-allotr-client': 'web' },
    });
    return response.json();
  }, path);

async function run(size, options) {
  const browser = await engines.chromium.launch();
  try {
    const { page, app, go, press, settle } = await openDemo(browser, {
      reducedMotion: true,
      ...options,
    });
    const c = (name, ok, detail) => check(size, name, ok, detail);
    const dialog = (name) => app.getByRole('dialog', { name });
    const button = (name, root = app) =>
      root.getByRole('button', { name, exact: typeof name === 'string' });
    /** What the detail keeps in its `⋮` menu. */
    const more = async (item, name) => {
      await press(button(`More for ${name}`).first());
      await press(app.getByRole('menuitem', { name: item }));
    };
    const shot = async (name) => {
      await settle();
      if (shots !== undefined)
        await page.screenshot({ path: join(shots, `${size}-${name}.png`) });
    };
    const fits = async (step) => {
      const wide = await sideways(page);
      c(`nothing scrolls sideways: ${step}`, !wide.length, wide.join('; '));
    };
    const available = async () =>
      (await api(page, '/v1/today')).available.amountMinor;
    const openDue = async (name) => {
      const [{ bills }, today] = await Promise.all([
        api(page, '/v1/bills'),
        api(page, '/v1/today'),
      ]);
      const { id } = bills.find((b) => b.name === name);
      return today.cycleBills.find((b) => b.billId === id && b.paidOn === null);
    };
    const show = async (name) => {
      await press(button(new RegExp(`^${name}`)).first());
      await settle();
    };

    /** A phone's detail is a sheet over the navigation. */
    const closeSheets = async () => {
      const sheets = app.getByRole('dialog');
      for (let open = await sheets.count(); open > 0; open--) {
        await page.keyboard.press('Escape');
        await settle();
      }
    };

    await go('budget/bills');
    const before = await available();

    // A part.
    await show('Phone plan');
    await shot('1-detail');
    await press(button('other amount…').first());
    const sheet = dialog('Pay Phone plan');
    await sheet.waitFor();
    await sheet.getByRole('textbox', { name: /^Phone plan/ }).fill('10');
    await press(sheet.getByRole('radio', { name: 'a part' }));
    await shot('2-part-sheet');
    await fits('pay sheet');
    await press(button('pay $10.00', sheet));
    await sheet.waitFor({ state: 'detached' });
    await settle();
    const part = await openDue('Phone plan');
    c(
      'the rest of a part-paid bill stays open',
      part?.amount.amountMinor === 1800 && part.partPaid.amountMinor === 1000,
      JSON.stringify(part),
    );
    c(
      'paying a part leaves available as it was',
      (await available()) === before,
    );
    await show('Phone plan');
    await app.getByText('$10.00 paid, $18.00 left').waitFor();
    await shot('3-part-paid');
    await fits('part-paid detail');

    // Two bills with one entry, one of them the rest of the part-paid one.
    await more('Also pay…', 'Phone plan');
    await sheet.waitFor();
    await press(button(/^Also pay Internet/, sheet));
    await shot('4-combined-sheet');
    await fits('combined sheet');
    await press(button('pay $63.00', sheet));
    await sheet.waitFor({ state: 'detached' });
    await settle();
    c(
      'both are paid',
      (await openDue('Phone plan')) === undefined &&
        (await openDue('Internet')) === undefined,
    );
    c('and available is still as it was', (await available()) === before);

    await go('budget/bills');
    await show('Phone plan');
    await app
      .getByText(
        'Paid in one entry with Internet, due Oct 12. Undoing reopens that one too.',
      )
      .waitFor();
    await shot('5-settled');
    await fits('settled detail');
    await press(button(/^Show the entry of/).last());
    await app.getByText('Phone plan, due').first().waitFor();
    await shot('6-entry');
    await fits('entry');

    // A new total for the entry that paid two bills: neither is guessed at.
    const combined = async () =>
      (await api(page, '/v1/transactions?limit=100')).transactions.find(
        (e) => e.billShares?.length === 2 && e.billName === 'Internet',
      );
    c('the entry lists both bills', (await combined()) !== undefined);
    await press(button(/^edit/).first());
    await app.getByRole('textbox', { name: /^amount/i }).fill('70');
    await press(button(/^save/i).first());
    await app
      .getByText(/is open again/)
      .first()
      .waitFor();
    await shot('7-entry-edited');
    await fits('edited entry');
    const opened = [await openDue('Internet'), await openDue('Phone plan')];
    c(
      'both bills are open again, the earlier part still paid',
      opened[0]?.amount.amountMinor === 4500 &&
        opened[1]?.amount.amountMinor === 1800,
      JSON.stringify(opened),
    );
    c(
      'available falls by the new total',
      // 70.00 has left the account and all 63.00 is held back again.
      (await available()) === before - 7000,
      String((await available()) - before),
    );

    // "That was all of it" releases what is left.
    await closeSheets();
    await go('budget/bills');
    await show('Phone plan');
    await more('That was all of it', 'Phone plan');
    await app.getByRole('button', { name: 'undo payment' }).first().waitFor();
    await settle();
    await shot('8-all-of-it');
    await fits('settled as it stands');
    c('the part settles it', (await openDue('Phone plan')) === undefined);
    c(
      'and what was left is released',
      (await available()) === before - 7000 + 1800,
      String((await available()) - before),
    );

    // An entry already logged, linked as a part.
    await closeSheets();
    await go('budget/bills');
    const unlinked = await available();
    await show('Climbing gym');
    const link = button(/^Link the entry of .* as a part of Climbing gym$/);
    await link.first().waitFor();
    await press(link.first());
    await app.getByText('part paid').first().waitFor();
    // A phone closes the detail on a link; open it again to see the parts.
    await closeSheets();
    await show('Climbing gym');
    await app
      .getByText(/ paid, .* left$/)
      .first()
      .waitFor();
    await shot('9-linked-part');
    await fits('linked part');
    const gym = await openDue('Climbing gym');
    c(
      'the entry is a part and the rest stays open',
      gym?.partPaid?.amountMinor > 0 &&
        gym.partPaid.amountMinor + gym.amount.amountMinor === 3200,
      JSON.stringify(gym),
    );
    c(
      'its amount is no longer held back twice',
      (await available()) === unlinked + (gym?.partPaid?.amountMinor ?? 0),
      String((await available()) - unlinked),
    );
    const errors = page.logs.filter((l) => l.startsWith('pageerror'));
    c('no page errors', errors.length === 0, errors.join(' | '));
  } catch (error) {
    check(size, 'scenario ran to the end', false, error.message);
  } finally {
    await browser.close();
  }
}

await run('1280', { width: 1280, height: 800 });
await run('390', { width: 390, height: 780, touch: true });
await run('360', { width: 360, height: 740, touch: true, scheme: 'dark' });
process.exit(failures === 0 ? 0 : 1);
