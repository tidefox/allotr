// What a phone's screens leave out or keep in view (docs/ui.md §6): a sheet's
// actions, the trend labels, the calendar's toolbar, today's bills and the
// settings for a keyboard.
//   node harness/phone-screens.mjs [webkit|chromium]
import './watchdog.mjs';
import { openDemo } from './demo.mjs';
import { engines } from './lib.mjs';

const engine = process.argv[2] ?? 'webkit';
let failures = 0;
function check(name, ok, detail = '') {
  if (!ok) failures++;
  console.log(
    `${ok ? 'PASS' : 'FAIL'} [phone-screens] ${engine}: ${name}${detail ? ` -- ${detail}` : ''}`,
  );
}

const browser = await engines[engine].launch();
// Short, so the lists in the sheets are longer than the room.
const { app, go, press, settle } = await openDemo(browser, {
  width: 390,
  height: 560,
  touch: true,
  reducedMotion: true,
  cube: 7,
});
const box = (locator) => locator.boundingBox();

await go('budget/budgets');
await press(app.getByRole('button', { name: /^groceries/i }).first());
const sheet = app.getByRole('dialog');
const edit = sheet.getByRole('button', { name: /^edit /i });
await edit.waitFor();
await settle();
const [outer, inner] = [await box(sheet), await box(edit)];
const scrolls = await sheet.evaluate((dialog) =>
  [...dialog.querySelectorAll('*')].some(
    (el) =>
      el.scrollHeight > el.clientHeight + 1 &&
      getComputedStyle(el).overflowY !== 'visible',
  ),
);
check('the budget sheet is longer than its room', scrolls);
check(
  'edit is in view without scrolling',
  inner.y >= outer.y && inner.y + inner.height <= outer.y + outer.height + 1,
  `${Math.round(inner.y + inner.height)} of ${Math.round(outer.y + outer.height)}`,
);
await press(sheet.getByRole('button', { name: 'Close' }).first());

await go('budget/bills');
await press(app.getByRole('button', { name: /^internet/i }).first());
await press(sheet.getByRole('button', { name: /^pay/i }).first());
await settle();
const confirm = app.getByRole('dialog').getByRole('button', { name: /pay/i });
if ((await confirm.count()) > 0) await press(confirm.last());
await settle();
const close = app.getByRole('dialog').getByRole('button', { name: 'Close' });
if ((await close.count()) > 0) await press(close.first());
await go('dashboard');
const total = app.getByText(/in bills/).first();
await total.waitFor().catch(() => {});
check(
  "today's total names the bill paid today",
  /\+ \$45\.00 in bills/.test(
    (await total.textContent().catch(() => '')) ?? '',
  ),
);

// A deleted entry is listed only on request, and can be brought back.
await go('transactions');
const rows = app.locator('main [data-entry]');
await press(rows.first());
await settle();
await press(sheet.getByRole('button', { name: /^delete/i }).first());
await settle();
const sure = sheet.getByRole('button', { name: /^delete/i });
if ((await sure.count()) > 0) await press(sure.last());
await settle();
await press(sheet.getByRole('button', { name: 'Close' }).first());
await settle();
const struck = rows.filter({ has: app.page().locator('.line-through') });
check('a deleted entry is not listed', (await struck.count()) === 0);
const listed = await rows.count();
await press(app.getByRole('button', { name: /^filter/i }).first());
await press(
  app.page().getByRole('menuitemcheckbox', { name: 'deleted entries' }),
);
await app.page().keyboard.press('Escape');
await settle();
check(
  'the filter menu lists it with its undo',
  (await struck.count()) === 1 && (await rows.count()) === listed + 2,
  `${await struck.count()} struck, ${listed} -> ${await rows.count()} rows`,
);
await press(struck.first());
check(
  'a deleted entry has restore',
  await sheet
    .getByRole('button', { name: /restore/i })
    .waitFor()
    .then(
      () => true,
      () => false,
    ),
);
await press(sheet.getByRole('button', { name: 'Close' }).first());
await settle();
await press(app.getByRole('button', { name: 'Remove deleted entries' }));
await settle();
check('removing its chip hides them again', (await rows.count()) === listed);

await go('reports/trends');
const plot = app.getByRole('img', { name: /trend|categor/i }).first();
const field = await box(plot);
const ends = await plot.evaluate((el) =>
  [...el.querySelectorAll(':scope > span')]
    .filter((s) => s.textContent.startsWith('$'))
    .map((s) => s.getBoundingClientRect())
    .map(({ left, right, top, bottom }) => ({ left, right, top, bottom })),
);
check('the trend lines have end labels', ends.length > 1, `${ends.length}`);
check(
  'no end label covers the plot or leaves the screen',
  ends.every((e) => e.left >= field.x + field.width - 1 && e.right <= 390),
);
check(
  'no end label covers another',
  ends.every((a, i) =>
    ends
      .slice(i + 1)
      .every((b) => a.bottom <= b.top + 1 || b.bottom <= a.top + 1),
  ),
);

await go('reports/calendar');
const toggle = await box(app.getByRole('button', { name: 'day spending' }));
check(
  'the layer toggles are four cubes tall',
  toggle.height <= 29,
  `${toggle.height}`,
);
check(
  'the note about bills is on the screen once',
  (await app
    .getByText('bill payments are not in day spending')
    .locator('visible=true')
    .count()) === 1,
);

await go('settings/app');
check(
  'the settings for a keyboard are left out',
  !(await app.getByText('single-key shortcuts').first().isVisible()) &&
    (await app.getByText('celebrations').first().isVisible()),
);

await browser.close();
console.log(failures === 0 ? 'ok' : `${failures} failed`);
process.exit(failures === 0 ? 0 : 1);
