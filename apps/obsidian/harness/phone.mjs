// The phone layout (docs/ui.md §2.4): nothing scrolls sideways, because
// Obsidian mobile opens its sidebars on that swipe, every sub-tab is in view,
// and a tall sheet stays on the screen and scrolls.
import './watchdog.mjs';
import { engines, newHarnessPage, startPlugin, still } from './lib.mjs';

let failures = 0;
function check(name, ok, detail = '') {
  if (!ok) failures++;
  console.log(
    `${ok ? 'PASS' : 'FAIL'} [phone] ${name}${detail ? ` -- ${detail}` : ''}`,
  );
}

const tabs = {
  accounts: ['on-budget', 'off-budget', 'credit'],
  budget: ['budgets', 'pools', 'bills', 'goals', 'ious'],
  reports: ['summary', 'trends', 'plan', 'calendar', 'cycles'],
  settings: ['money', 'categories', 'policies', 'app', 'data'],
};
const destinations = [
  'dashboard',
  'accounts',
  'transactions',
  'budget',
  'reports',
];

const browser = await engines.chromium.launch();
const { page } = await newHarnessPage(browser, {
  viewport: { width: 402, height: 874 },
  query: '?platform=ios',
  context: { hasTouch: true, isMobile: true },
});
page.setDefaultTimeout(8000);
await startPlugin(page);
await page.evaluate(async () => {
  const runtime = await window.plugin.getRuntime();
  const send = async (method, path, body) => {
    const response = await runtime.fetch(path, {
      method,
      headers: {
        'content-type': 'application/json',
        'x-allotr-client': 'web',
      },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`${path}: ${await response.text()}`);
  };
  await send('PUT', '/v1/settings/setup', { finished: true, handled: [] });
  await send('POST', '/v1/accounts', {
    name: 'Everyday',
    currency: 'USD',
    openingBalance: { amountMinor: 250000, currency: 'USD' },
  });
  window.harness.clickRibbon();
});
await page.getByText('left today').first().waitFor();

/** What could be swiped sideways, and which sub-tabs are cut or off screen. */
const problems = () =>
  page.evaluate(() => {
    const root = document.querySelector('.allotr-host').shadowRoot;
    const wide = window.innerWidth;
    const swipes = [...root.querySelectorAll('*')]
      .filter(
        (el) =>
          el.scrollWidth > el.clientWidth + 1 &&
          /auto|scroll/.test(getComputedStyle(el).overflowX),
      )
      .map((el) => `scrolls: ${el.getAttribute('aria-label') ?? el.className}`);
    const cut = [
      ...root.querySelectorAll('nav[aria-label="Sections"] a'),
    ].flatMap((el) => {
      const box = el.getBoundingClientRect();
      const label = el.querySelector('span') ?? el;
      return box.left < 0 ||
        box.right > wide ||
        label.scrollWidth > label.clientWidth
        ? [`cut: ${el.textContent}`]
        : [];
    });
    return [...swipes, ...cut];
  });

/** Adds pools to the two that every ledger starts with. */
const addPools = (names) =>
  page.evaluate(async (list) => {
    const runtime = await window.plugin.getRuntime();
    for (const name of list)
      await runtime.fetch('/v1/pools', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-allotr-client': 'web',
        },
        body: JSON.stringify({ name, kind: 'savings' }),
      });
    await runtime.shared.queryClient.invalidateQueries();
  }, names);
const pools = () =>
  page.locator('[data-slot=summary] ul').evaluate((el) => {
    const boxes = [...el.querySelectorAll('a')].map((a) =>
      a.getBoundingClientRect(),
    );
    return {
      shown: getComputedStyle(el).display !== 'none',
      count: boxes.length,
      rows: new Set(boxes.map((b) => Math.round(b.top))).size,
      // Amounts end the link; none may be cut or leave its cell.
      whole: [...el.querySelectorAll('a')].every((a) => {
        const amount = a.lastElementChild.getBoundingClientRect();
        const cell = a.getBoundingClientRect();
        return amount.left >= cell.left && amount.right <= cell.right + 0.5;
      }),
      inside: boxes.every((b) => b.left >= 0 && b.right <= window.innerWidth),
    };
  });

async function open(screen, sub) {
  if (screen === 'settings')
    await page.locator('[data-slot=strip] a[href$="/settings"]').tap();
  else
    await page
      .locator('nav[data-slot=nav] a')
      .nth(destinations.indexOf(screen))
      .tap();
  if (sub !== undefined)
    await page
      .locator(`nav[aria-label="Sections"] a[href$="/${screen}/${sub}"]`)
      .tap();
  await page.waitForTimeout(250);
}

// --- the locked structure (docs/ui.md §2.4)
const structure = await page.evaluate(() => {
  const root = document.querySelector('.allotr-host').shadowRoot;
  const rows = [
    '[data-slot=summary]',
    '[data-slot=strip]',
    '#content',
    '[data-slot=command]',
    '[data-slot=nav]',
  ].map((s) => root.querySelector(s).getBoundingClientRect());
  return {
    stacked: rows.every((r, i) => i === 0 || r.top >= rows[i - 1].bottom - 1),
    gaps: rows.slice(1).map((r, i) => r.top - rows[i].bottom),
    tabs: [...root.querySelectorAll('[data-slot=nav] a')].map((a) =>
      a.getAttribute('href'),
    ),
    tiles: [...root.querySelectorAll('#content h2')].map((h) => h.textContent),
  };
});
check(
  'the five rows and the five tabs are in order',
  structure.stacked &&
    structure.tabs.join() === '/,/accounts,/transactions,/budget,/reports',
  JSON.stringify(structure.tabs),
);
check(
  'the gaps between the five rows are the same',
  structure.gaps.every((gap) => Math.abs(gap - structure.gaps[0]) < 0.6),
  structure.gaps.map((gap) => gap.toFixed(1)).join(' '),
);
const order = ['today’s entries', 'budgets', 'this cycle', 'next 7 days'].map(
  (title) => structure.tiles.findIndex((t) => t.startsWith(title)),
);
check(
  'the Dashboard shows entries and budgets before the cycle chart',
  order.every((at, i) => at >= 0 && (i === 0 || at > order[i - 1])),
  structure.tiles.join(' · '),
);

// Up to four pools share one row, down to 360 px (docs/ui.md §2.4).
for (const [count, names] of [
  [2, []],
  [3, ['Travel']],
  [4, ['Home']],
]) {
  await addPools(names);
  await page
    .locator(`[data-slot=summary] ul > li:nth-child(${count})`)
    .waitFor();
  for (const width of [402, 360]) {
    await page.setViewportSize({ width, height: 874 });
    await page.waitForTimeout(150);
    const row = await pools();
    check(
      `${width} px: ${count} pools share one row and no amount is cut`,
      row.count === count && row.rows === 1 && row.whole && row.inside,
      JSON.stringify(row),
    );
  }
}
// More than four wrap.
await addPools(['Gifts', 'Studies']);
await page.locator('[data-slot=summary] ul > li:nth-child(6)').waitFor();

for (const width of [402, 360]) {
  await page.setViewportSize({ width, height: 874 });
  await open('dashboard');
  const onDashboard = await pools();
  check(
    `${width} px: every pool is in view on the Dashboard`,
    onDashboard.shown &&
      onDashboard.count === 6 &&
      onDashboard.whole &&
      onDashboard.inside,
    JSON.stringify(onDashboard),
  );
  const found = (await problems()).map((p) => `dashboard ${p}`);
  await open('transactions');
  check(
    `${width} px: the pools row leaves the other screens`,
    !(await pools()).shown,
  );
  found.push(...(await problems()).map((p) => `transactions ${p}`));
  for (const [screen, subs] of Object.entries(tabs))
    for (const sub of subs) {
      await open(screen, sub);
      found.push(...(await problems()).map((p) => `${screen}/${sub} ${p}`));
    }
  check(
    `${width} px: nothing scrolls sideways and every sub-tab fits`,
    found.length === 0,
    found.join('; '),
  );
}

// --- the largest cube on the narrowest phone
const setCube = async (size) => {
  await open('settings', 'app');
  await page
    .getByLabel('Cube size')
    .getByText(String(size), { exact: true })
    .first()
    .tap();
  await page.waitForTimeout(200);
};
await page.setViewportSize({ width: 360, height: 874 });
await setCube(9);
const cramped = [];
for (const [screen, subs] of Object.entries(tabs)) {
  await open(screen, subs[0]);
  cramped.push(...(await problems()).map((p) => `${screen} ${p}`));
}
check(
  '360 px, cube 9: every sub-tab name is whole',
  cramped.length === 0,
  cramped.join('; '),
);
await setCube(8);

// --- a screen starts at the top, whatever the one before was scrolled to
await page.setViewportSize({ width: 360, height: 640 });
const content = page.locator('#content > div > .scroll');
const scrolled = () => content.evaluate((el) => Math.round(el.scrollTop));
await open('settings', 'categories');
await content.evaluate((el) => {
  el.scrollTop = el.scrollHeight;
});
const before = await scrolled();
await open('settings', 'app');
await page.waitForTimeout(200);
const onSubTab = await scrolled();
await content.evaluate((el) => {
  el.scrollTop = el.scrollHeight;
});
await open('reports');
await page.waitForTimeout(200);
check(
  'a new sub-tab and a new screen start at the top',
  before > 0 && onSubTab === 0 && (await scrolled()) === 0,
  `${before} px before, then ${onSubTab} and ${await scrolled()}`,
);
await page.setViewportSize({ width: 402, height: 874 });

// --- cover order has no tab on a phone: Budgets links to it and stays selected
await open('budget', 'budgets');
await page.locator('main a[href$="/budget/cover-order"]').tap();
await page.getByText('try it', { exact: true }).waitFor();
check(
  'cover order opens from Budgets, which stays selected',
  (await page
    .locator('nav[aria-label="Sections"] a[aria-current=page]')
    .textContent()) === 'budgets',
);

// --- a tall sheet
const sheet = (name) =>
  page.getByRole('dialog', { name }).evaluate((el) => {
    const host = document.querySelector('.allotr-host').getBoundingClientRect();
    const box = el.getBoundingClientRect();
    const body = el.querySelector('.scroll');
    return {
      top: Math.round(box.top - host.top),
      bottom: Math.round(host.bottom - box.bottom),
      scrolls: body.scrollHeight > body.clientHeight + 1,
      swipes: body.scrollWidth > body.clientWidth + 1,
    };
  });
await page.setViewportSize({ width: 402, height: 874 });
await open('transactions');
await page.getByRole('button', { name: /^filter/i }).tap();
await page.getByRole('dialog', { name: /filter/i }).waitFor();
await page.waitForTimeout(500);
const filter = await sheet(/filter/i);
check(
  'the filter sheet stays on the screen and scrolls',
  filter.top > 0 && filter.bottom >= 0 && filter.scrolls && !filter.swipes,
  JSON.stringify(filter),
);
await page.getByRole('button', { name: 'Close' }).first().tap();
await page.getByRole('dialog').waitFor({ state: 'detached' });

// --- the log panel is there at once and stays above the on-screen keyboard
// React Aria hides a modal for up to 0.6 s on a touch device while it waits
// for the keyboard that an input's focus brings up. Ours has to show at once.
await page.getByRole('button', { name: 'Log an entry' }).tap();
const logPanel = page.getByRole('dialog', { name: 'Log an entry' });
await logPanel.waitFor({ state: 'attached' });
const hiddenFor = await logPanel.evaluate(async (dialog) => {
  const started = performance.now();
  const seen = () => {
    for (let el = dialog; el !== null; el = el.parentElement) {
      const style = getComputedStyle(el);
      if (
        style.opacity === '0' ||
        style.visibility === 'hidden' ||
        style.clipPath !== 'none' ||
        (style.maskImage !== 'none' && style.maskImage !== '')
      )
        return false;
    }
    return true;
  };
  while (!seen() && performance.now() - started < 2000)
    await new Promise((resolve) => requestAnimationFrame(resolve));
  return Math.round(performance.now() - started);
});
check('the log panel shows at once', hiddenFor < 100, `${hiddenFor} ms`);
const KEYBOARD = 320;
const keyboard = (px) =>
  page.evaluate((covered) => {
    const viewport = window.visualViewport;
    Object.defineProperty(viewport, 'height', {
      configurable: true,
      get: () => window.innerHeight - covered,
    });
    viewport.dispatchEvent(new Event('resize'));
  }, px);
await keyboard(KEYBOARD);
await page.waitForTimeout(400);
const above = await logPanel.evaluate((dialog, covered) => {
  const box = dialog.getBoundingClientRect();
  const amount = dialog.querySelector('input').getBoundingClientRect();
  const button = dialog
    .querySelector('button[type=submit]')
    .getBoundingClientRect();
  const line = window.innerHeight - covered;
  return {
    fits: box.bottom <= line + 1 && box.top > 0,
    amount: amount.top >= box.top && amount.bottom <= line,
    button: button.height > 0 && button.bottom <= line + 1,
  };
}, KEYBOARD);
check(
  'the log panel stays above the keyboard, with its amount and button',
  above.fits && above.amount && above.button,
  JSON.stringify(above),
);
await keyboard(0);
await logPanel.getByRole('button', { name: 'Close' }).tap();
await logPanel.waitFor({ state: 'detached' });

// --- a sheet dropped while open plays its exit inside the app, not on the page
await page.evaluate(() => {
  window.strays = 0;
  new MutationObserver((records) => {
    for (const record of records)
      for (const node of record.addedNodes)
        if (node.classList?.contains('sheet-overlay')) window.strays++;
  }).observe(document.body, { childList: true });
});
await page.getByRole('button', { name: 'Commands' }).tap();
const paycheck = page.getByRole('option', { name: 'plan the paycheck' });
await paycheck.waitFor();
await still(page);
await paycheck.tap();
await page.getByRole('dialog', { name: /payday/i }).waitFor();
await page.waitForTimeout(500);
const payday = await sheet(/payday/i);
check(
  'the payday sheet stays on the screen',
  payday.top > 0 && payday.bottom >= 0,
  JSON.stringify(payday),
);
await page.keyboard.press('Escape');
await page
  .getByRole('dialog', { name: /payday/i })
  .waitFor({ state: 'detached' });
check(
  'a closing sheet adds nothing to the page around the app',
  (await page.evaluate(() => window.strays)) === 0,
);

const errors = page.logs.filter((l) => /^(pageerror|error)/.test(l));
check('no console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
process.exit(failures === 0 ? 0 : 1);
