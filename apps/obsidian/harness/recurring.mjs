// An auto-posted repeating entry across restarts, with made-up data: the
// plugin is closed, the clock passes a due date, and it is opened twice.
//   node harness/recurring.mjs [chromium|webkit|all]
import './watchdog.mjs';
import { engines, newHarnessPage, startPlugin } from './lib.mjs';

const which = process.argv[2] ?? 'chromium';
let failures = 0;
function check(engine, name, ok, detail = '') {
  if (!ok) failures++;
  console.log(
    `${ok ? 'PASS' : 'FAIL'} [${engine}] ${name}${detail ? ` -- ${detail}` : ''}`,
  );
}

const api = (page, method, path, body) =>
  page.evaluate(
    async ([method, path, body]) => {
      const rt = await window.plugin.getRuntime();
      const r = await rt.fetch(path, {
        method,
        headers: {
          'x-allotr-client': 'web',
          ...(body === null ? {} : { 'content-type': 'application/json' }),
        },
        body: body === null ? null : JSON.stringify(body),
      });
      return { status: r.status, body: await r.json().catch(() => null) };
    },
    [method, path, body ?? null],
  );

const posted = async (page) =>
  (await api(page, 'GET', '/v1/transactions?limit=200')).body.transactions
    .filter((t) => t.recurring !== undefined)
    .map((t) => `${t.occurredOn} ${t.recurring.auto ? 'auto' : 'hand'}`);

/** Saves what there is and unloads the plugin, as closing the app does. */
async function close(page) {
  await page.evaluate(async () => {
    await (await window.plugin.getRuntime()).flush();
    await window.harness.unloadPlugin(window.plugin);
    await new Promise((r) => setTimeout(r, 500));
  });
}

async function open(page) {
  await startPlugin(page);
  await page.evaluate(() => window.plugin.getRuntime());
  // Startup looks at the other devices first, then does the scheduled work.
  await page.waitForTimeout(2000);
}

/** Moves the stopped clock. */
const setClock = (page, iso) =>
  page.evaluate((now) => {
    const Stopped = window.Date;
    window.Date = new Proxy(Stopped, {
      construct: (target, args, newTarget) =>
        Reflect.construct(target, args.length === 0 ? [now] : args, newTarget),
      get: (target, key) =>
        key === 'now' ? () => now : Reflect.get(target, key),
    });
  }, Date.parse(iso));

async function run(engine, browser) {
  const c = (name, ok, detail) => check(engine, name, ok, detail);
  const { context, page } = await newHarnessPage(browser, {
    query: `?vault=recurring-${Date.now()}`,
    now: '2026-03-10T12:00:00Z',
  });
  await open(page);
  await api(page, 'PATCH', '/v1/settings/ledger', {
    timeZone: 'UTC',
    defaultCurrency: 'EUR',
  });
  const account = async (name, budgetGroup) =>
    (
      await api(page, 'POST', '/v1/accounts', {
        name,
        currency: 'EUR',
        budgetGroup,
        openingBalance: { amountMinor: 100_000, currency: 'EUR' },
      })
    ).body.id;
  const from = await account('Everyday', 'on');
  const to = await account('Rainy day', 'off');
  const made = await api(page, 'POST', '/v1/recurring', {
    kind: 'transfer',
    fromAccountId: from,
    toAccountId: to,
    amount: { amountMinor: 10_000, currency: 'EUR' },
    mode: 'auto',
    schedule: { unit: 'week', every: 1, first: '2026-03-12' },
  });
  c('the repeating transfer is added', made.status === 201, `${made.status}`);
  c('nothing is posted before its date', (await posted(page)).length === 0);
  await close(page);

  await setClock(page, '2026-03-16T12:00:00Z');
  await open(page);
  const first = await posted(page);
  c(
    'opening after the date posts it',
    first.length === 1 && first[0] === '2026-03-12 auto',
    first.join(', '),
  );
  await close(page);
  await open(page);
  const second = await posted(page);
  c(
    'opening again posts nothing more: exactly one entry',
    second.length === 1,
    second.join(', '),
  );
  const errors = page.logs.filter((l) => l.startsWith('pageerror'));
  c('no page errors', errors.length === 0, errors.join(' | '));
  await context.close();
}

for (const [engine, type] of Object.entries(engines)) {
  if (which !== 'all' && which !== engine) continue;
  const browser = await type.launch();
  try {
    await run(engine, browser);
  } catch (error) {
    check(engine, 'scenario ran to the end', false, error.message);
  } finally {
    await browser.close();
  }
}
process.exit(failures === 0 ? 0 : 1);
