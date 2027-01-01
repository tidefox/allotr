// What starting costs, as medians, in milliseconds.
// Obsidian's share, paid by everyone at every launch:
//   load     evaluating main.js and onload (the shell)
// Ours, paid when Allotr is first opened, each from the tap on the ribbon:
//   screen   the loading screen is in the page
//   appLoad  evaluating the rest of main.js (its own duration)
//   frame    the app has drawn and the loading screen is gone
//   figure   "left today" is shown
//   node harness/startup.mjs [chromium|webkit] [--throttle=4] [--runs=7] [--rows=1500]
import { engines, newHarnessPage, ORIGIN, startPlugin } from './lib.mjs';

const option = (name, fallback) =>
  Number(
    process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ??
      fallback,
  );
const engine = process.argv[2]?.startsWith('--')
  ? 'chromium'
  : (process.argv[2] ?? 'chromium');
const throttle = option('throttle', 4);
const runs = option('runs', 7);
const rows = option('rows', 1500);

const browser = await engines[engine].launch();
const { context, page } = await newHarnessPage(browser, {
  viewport: { width: 390, height: 844 },
});
page.setDefaultTimeout(120000);

// A made-up ledger, saved on this "device".
await startPlugin(page);
await page.evaluate(() => window.harness.clickRibbon());
await page.getByText('left today').first().waitFor();
await page.evaluate(async (count) => {
  const runtime = window.plugin.runtime;
  const call = async (path, body) => {
    const response = await runtime.fetch(path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        'content-type': 'application/json',
        'x-allotr-client': 'web',
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (!response.ok)
      throw new Error(`${path}: ${response.status} ${await response.text()}`);
    return response.json();
  };
  const day = (ago) =>
    new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);
  const account = await call('/v1/accounts', {
    name: 'Example checking',
    kind: 'asset',
    currency: 'USD',
    budgetGroup: 'on',
    openingBalance: { amountMinor: 900000, currency: 'USD' },
    openedOn: day(300),
  });
  const { categories } = await call('/v1/categories');
  const expense = categories.filter((c) => c.kind === 'expense');
  for (let i = 0; i < count; i++)
    await call('/v1/transactions', {
      kind: 'expense',
      accountId: account.id ?? account.account.id,
      amount: { amountMinor: 100 + ((i * 37) % 900), currency: 'USD' },
      categoryId: expense[i % expense.length].id,
      occurredOn: day(i % 280),
      note: `Example ${i % 40}`,
    });
  await runtime.flush();
}, rows);

if (throttle > 1 && engine === 'chromium') {
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
}

const samples = [];
for (let run = 0; run < runs; run++) {
  await page.goto(`${ORIGIN}/`);
  samples.push(
    await page.evaluate(async () => {
      const text = await (await fetch('/main.js')).text();
      // A comment of its own per run, so no engine reuses compiled code.
      const code = `${text}\n//${Math.random()}`;
      let longest = 0;
      if (window.PerformanceObserver?.supportedEntryTypes.includes('longtask'))
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries())
            longest = Math.max(longest, entry.duration);
        }).observe({ entryTypes: ['longtask'] });
      const shadow = () =>
        document.querySelector('.allotr-host')?.shadowRoot?.textContent ?? '';
      const until = async (test) => {
        while (!test())
          await new Promise((resolve) => requestAnimationFrame(resolve));
        return performance.now();
      };
      const t0 = performance.now();
      window.plugin = await window.harness.loadPlugin(code);
      const loaded = performance.now();
      window.harness.clickRibbon();
      const covered = () => document.querySelector('.allotr-loading') !== null;
      if (!covered()) throw new Error('no loading screen on the tap');
      document.querySelector('.allotr-loading').getBoundingClientRect();
      const screen = performance.now();
      const frame = await until(() => !covered());
      const figure = await until(() => shadow().includes('left today'));
      return {
        load: loaded - t0,
        screen: screen - loaded,
        appLoad: window.plugin.appLoadMs,
        frame: frame - loaded,
        figure: figure - loaded,
        longest,
        ...window.plugin.runtime.timings,
      };
    }),
  );
}
const median = (values) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const result = Object.fromEntries(
  Object.keys(samples[0]).map((key) => [
    key,
    Math.round(median(samples.map((s) => s[key] ?? 0)) * 10) / 10,
  ]),
);
console.log(engine, `cpu/${throttle}`, `${rows} entries`, result);
await browser.close();
