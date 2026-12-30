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
    await press(button('also pay…').first());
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
    await app.getByText(/Paid in one entry with Internet/).waitFor();
    await shot('5-settled');
    await fits('settled detail');
    await press(button(/^Show the entry of/).last());
    await app.getByText('Phone plan, due').first().waitFor();
    await shot('6-entry');
    await fits('entry');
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
