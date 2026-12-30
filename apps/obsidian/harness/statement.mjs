// Importing a made-up bank statement in Settings, data: the columns are
// confirmed, the rows reviewed and imported, and the same file again finds
// nothing new. At a desktop width and on a 360 px phone.
//   node harness/statement.mjs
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
    `${ok ? 'PASS' : 'FAIL'} [statement ${size}] ${name}${detail ? ` -- ${detail}` : ''}`,
  );
}

// Day or month first cannot be told from these dates, so the plugin asks.
// The demo ledger's Everyday account is reconciled on 10 October and already
// has the card payment of the 14th and the grocer of the 15th.
const statement = [
  'Date,Details,Paid out,Paid in,Branch',
  '05/10/2026,Green Basket,51.00,,North',
  '11/10/2026,Bean Street Coffee,4.50,,North',
  '11/10/2026,Bean Street Coffee,4.50,,North',
  '11/10/2026,Paper Lantern stationery and picture framing workshop,18.00,,South',
  '12/10/2026,Paper Lantern stationery and picture framing workshop,7.25,,South',
  '12/10/2026,Card payment,300.00,,',
  '12/10/2026,Corner grocer,18.70,,North',
  '12/10/2026,Sold a chair,,25.00,',
  '12/10/2026,To the emergency fund,100.00,,',
  '00/10/2026,No such day,1.00,,',
  '12/10/2026,Unreadable amount,twelve,,',
  '12/10/2026,Neither in nor out,,,',
  '',
].join('\n');

const long = [
  'Date,Description,Amount',
  ...Array.from(
    { length: 1000 },
    (_, i) => `2026-10-${String(11 + (i % 4))},Stall ${String(i)},-1.00`,
  ),
  '',
].join('\n');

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

async function run(size, options) {
  const browser = await engines.chromium.launch();
  const { page, app, go, press, settle } = await openDemo(browser, {
    reducedMotion: true,
    ...options,
  });
  const c = (name, ok, detail) => check(size, name, ok, detail);
  const dialog = app.getByRole('dialog').first();
  const shot = async (name) => {
    await settle();
    if (shots !== undefined)
      await page.screenshot({ path: join(shots, `${size}-${name}.png`) });
  };
  const fits = async (step) => {
    const wide = await sideways(page);
    c(`nothing scrolls sideways: ${step}`, wide.length === 0, wide.join('; '));
  };
  /** Opens a menu by its button and takes the named item. */
  const pick = async (button, item) => {
    await press(app.getByRole('button', { name: button }).first());
    await press(
      app
        .getByRole('menuitem', { name: item, exact: true })
        .or(app.getByRole('menuitemradio', { name: item, exact: true }))
        .first(),
    );
    await settle();
  };
  const choose = async (name, text) => {
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      press(app.getByRole('button', { name: 'choose statement' })),
    ]);
    await chooser.setFiles({
      name,
      mimeType: 'text/csv',
      buffer: Buffer.from(text),
    });
    await dialog.waitFor();
    await pick(/^account/, 'Everyday');
  };
  const group = (name) => app.getByRole('radio', { name });
  const balance = () =>
    page.evaluate(async () => {
      const runtime = await window.plugin.getRuntime();
      const response = await runtime.fetch('/v1/accounts', {
        headers: { 'x-allotr-client': 'web' },
      });
      const { accounts } = await response.json();
      return accounts.find((a) => a.name === 'Everyday').balance.amountMinor;
    });

  await go('settings/data');
  await shot('0-settings');
  const before = await balance();

  await choose('october.csv', statement);
  await app
    .getByText('The dates do not say')
    .waitFor()
    .catch(async (e) => {
      await page.screenshot({
        path: '/tmp/claude-501/s/068810732489/scratchpad/debug.png',
      });
      throw e;
    });
  await shot('1-mapping');
  await fits('mapping');
  await app
    .getByRole('button', { name: 'Show the rows' })
    .scrollIntoViewIfNeeded();
  await shot('1-mapping-end');
  await pick(/^date order/, 'day first (31/12)');
  await press(app.getByRole('button', { name: 'Show the rows' }));
  await group(/^new/).waitFor();
  await shot('2-review-top');
  await fits('review');
  c(
    'the lines that cannot be read are listed',
    await app.getByText('3 lines were not read').isVisible(),
  );
  const counts = async () =>
    (await app.getByRole('radio').allInnerTexts()).join(', ');
  c(
    'the rows are grouped',
    (await counts()) === 'new 6, logged 2, left out 1',
    await counts(),
  );

  // Both rows of the long name at once, then what is left.
  await pick(/^category for Paper Lantern/, 'Shopping');
  await pick(/^what to do with To the emergency fund/, 'Emergency');
  await pick(/^category for Sold a chair/, 'Other income');
  await group(/^new/).scrollIntoViewIfNeeded();
  await shot('2-review-rows');
  await press(group(/^logged/));
  await group(/^logged/).scrollIntoViewIfNeeded();
  await shot('2-review-logged');
  await press(group(/^left out/));
  await group(/^left out/).scrollIntoViewIfNeeded();
  await shot('2-review-left-out');
  await press(group(/^new/));
  await press(
    app.getByRole('button', { name: /^what to do with Bean Street/ }).first(),
  );
  await shot('2-review-menu');
  await page.keyboard.press('Escape');
  await settle();

  await press(app.getByRole('button', { name: 'Import 6 rows' }));
  await app.getByText('6 entries added.').waitFor();
  await shot('3-result');
  await fits('result');
  const after = await balance();
  c(
    'the balance moves by the rows added',
    after - before === -450 - 450 - 1800 - 725 + 2500 - 10000,
    String(after - before),
  );
  await press(app.getByRole('button', { name: 'Done' }));
  await settle();
  await app
    .getByRole('button', { name: /^undo the import into/ })
    .scrollIntoViewIfNeeded();
  await shot('4-recent');

  // The same file again: the columns are remembered, the order is in the file
  // only as the user's answer, and nothing is new.
  await choose('october.csv', statement);
  if (await app.getByRole('button', { name: 'Show the rows' }).isVisible()) {
    await pick(/^date order/, 'day first (31/12)');
    await press(app.getByRole('button', { name: 'Show the rows' }));
  }
  await group(/^new/).waitFor();
  c(
    'the same file again has nothing new',
    (await counts()) === 'new 0, logged 8, left out 1',
    await counts(),
  );
  c(
    'there is nothing to import',
    await app.getByText('Nothing new to import.').isVisible(),
  );
  await shot('5-again');
  await press(app.getByRole('button', { name: 'Done' }).last());
  await settle();

  // A later download that words one payment otherwise: still nothing new.
  await choose(
    'later.csv',
    statement.replace('12/10/2026,Corner grocer', '12/10/2026,CRN GROCER 0042'),
  );
  await group(/^logged/).waitFor();
  c(
    'a reworded row is not new',
    (await counts()) === 'new 0, logged 8, left out 1',
    await counts(),
  );
  await press(group(/^logged/));
  const reworded = app.getByText('worded differently now');
  await reworded.scrollIntoViewIfNeeded();
  c('and the review says why', await reworded.isVisible());
  await shot('5-reworded');
  await fits('reworded');
  await press(app.getByRole('button', { name: 'Cancel' }));
  await settle();

  await press(app.getByRole('button', { name: /^undo the import into/ }));
  await app.getByText('6 entries undone.').waitFor();
  c('undo restores the balance', (await balance()) === before);
  await shot('6-undone');
  await choose('october.csv', statement);
  await group(/^new/).waitFor();
  c(
    'after undo the file is new again',
    (await counts()) === 'new 6, logged 2, left out 1',
    await counts(),
  );
  await press(app.getByRole('button', { name: 'Cancel' }));
  await settle();

  // A long file stays usable.
  const started = Date.now();
  await choose('long.csv', long);
  await press(app.getByRole('button', { name: 'Show the rows' }));
  await group(/^new/).waitFor();
  const read = Date.now() - started;
  await pick('all other spending', 'Other');
  await app.getByRole('button', { name: 'Import 1000 rows' }).waitFor();
  await shot('7-long');
  await fits('1,000 rows');
  await press(app.getByRole('button', { name: 'Import 1000 rows' }));
  await app.getByText('1000 entries added.').waitFor({ timeout: 60_000 });
  c('a file of 1,000 rows is imported', true, `review after ${read} ms`);

  const errors = page.logs.filter((l) => /^(error|pageerror)/.test(l));
  c('no errors on the console', errors.length === 0, errors.join('\n'));
  await browser.close();
}

await run('desktop', {});
await run('phone', { width: 360, height: 780, touch: true });
process.exit(failures === 0 ? 0 : 1);
