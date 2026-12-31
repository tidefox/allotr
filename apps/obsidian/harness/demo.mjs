// A made-up ledger that fills every screen, and one call that opens it:
//
//   const { page, app, go, press, settle } = await openDemo(browser, {
//     width: 390, height: 780, scheme: 'dark', touch: true,
//   });
//   await go('budget/bills');
//
// Everything is seeded through the plugin's own API: one import bundle
// (docs/architecture.md "Import bundle"), then the goals, which a bundle
// does not carry. The clock stands still, so every run looks the same.
import { newHarnessPage, startPlugin, still } from './lib.mjs';

/** Day 21 of the 30 from the September paycheck to the October payday. */
export const DEMO_NOW = '2026-10-15T14:20:00.000Z';

// --- the ledger -------------------------------------------------------------

const usd = (amount) => ({
  amountMinor: Math.round(amount * 100),
  currency: 'USD',
});

/** Recorded as the payee instead of a note, for the payee report to rank. */
const payees = new Set([
  'Green Basket',
  'Corner grocer',
  'Olive Yard',
  'Harbour pharmacy',
  'Paper & Pine Books',
]);
const spent = (occurredOn, time, account, category, note, amount, more) => ({
  kind: 'expense',
  occurredOn,
  ...(time === null ? {} : { time }),
  account,
  category,
  ...(payees.has(note) ? { payee: note } : { note }),
  amount: usd(amount),
  ...more,
});
/** One expense over several categories. */
const shared = (occurredOn, time, account, note, lines) => ({
  kind: 'expense',
  occurredOn,
  time,
  account,
  note,
  amount: usd(lines.reduce((sum, [, amount]) => sum + amount, 0)),
  lines: lines.map(([category, amount]) => ({
    category,
    amount: usd(amount),
  })),
});
const got = (occurredOn, account, category, note, amount) => ({
  kind: 'income',
  occurredOn,
  account,
  category,
  note,
  amount: usd(amount),
});
const moved = (occurredOn, from, to, note, amount, more) => ({
  kind: 'transfer',
  occurredOn,
  from,
  to,
  note,
  sent: usd(amount),
  ...more,
});

const DAILY = 'Everyday';
const CARD = 'Credit card';
const GROCERIES = 'Food/Groceries';
const EATING_OUT = 'Food/Eating out';
const SUBSCRIPTIONS = 'Bills and subscriptions';

const bills = [
  { name: 'Rent', dueDay: 1, category: 'Housing/Rent', amount: 1380 },
  { name: 'Electricity', dueDay: 8, category: 'Housing/Utilities', amount: 64 },
  { name: 'Internet', dueDay: 12, category: SUBSCRIPTIONS, amount: 45 },
  { name: 'Phone plan', dueDay: 17, category: SUBSCRIPTIONS, amount: 28 },
  { name: 'Climbing gym', dueDay: 20, category: 'Health', amount: 32 },
  {
    name: 'Music streaming',
    dueDay: 22,
    category: SUBSCRIPTIONS,
    amount: 11,
    account: CARD,
  },
];
const dueDates = {
  Rent: ['2026-08-01', '2026-09-01', '2026-10-01'],
  Electricity: ['2026-08-08', '2026-09-08', '2026-10-08'],
  // Not paid in October, so it is three days late.
  Internet: ['2026-08-12', '2026-09-12'],
  'Phone plan': ['2026-08-17', '2026-09-17'],
  'Climbing gym': ['2026-08-20', '2026-09-20'],
  'Music streaming': ['2026-08-22', '2026-09-22'],
};
const billRef = (name, dueOn) => `${name} ${dueOn}`;
const billEntries = bills.flatMap(({ name, category, amount, account }) =>
  dueDates[name].map((dueOn) =>
    spent(dueOn, null, account ?? DAILY, category, name, amount, {
      ref: billRef(name, dueOn),
    }),
  ),
);

/** What happens after every paycheck. */
const payday = (day) => [
  got(day, DAILY, 'Paycheck', 'Paycheck', 3200),
  moved(day, DAILY, 'Emergency', 'Monthly saving', 650),
  moved(day, DAILY, 'Holiday', 'Holiday fund', 150),
];

const firstCycle = [
  ...payday('2026-07-24'),
  spent('2026-07-25', '10:40', DAILY, GROCERIES, 'Green Basket', 71.2),
  moved('2026-07-26', DAILY, 'Cash', 'Cash machine', 60),
  spent('2026-07-28', '08:20', CARD, 'Transport', 'City transit pass', 42),
  spent('2026-07-30', '19:10', CARD, EATING_OUT, 'Lucky Noodle', 24.6),
  got('2026-07-31', 'Emergency', 'Interest', 'Interest', 5.1),
  spent('2026-08-02', '11:05', DAILY, GROCERIES, 'Green Basket', 66.35),
  spent('2026-08-04', '20:15', CARD, 'Fun', 'Lantern Cinema', 18),
  spent('2026-08-06', '13:00', 'Cash', EATING_OUT, 'Taco stand', 9.5),
  spent('2026-08-09', '10:50', DAILY, GROCERIES, 'Corner grocer', 58.9),
  spent('2026-08-11', '15:30', CARD, 'Shopping', 'Paper & Pine Books', 31.4),
  moved('2026-08-14', DAILY, CARD, 'Card payment', 380),
  spent('2026-08-15', '12:20', CARD, EATING_OUT, 'Fern Street Bakery', 16.8),
  spent('2026-08-16', '11:15', DAILY, GROCERIES, 'Green Basket', 74.05),
  spent('2026-08-18', '17:45', CARD, 'Health', 'Harbour pharmacy', 13.75),
  spent('2026-08-21', '21:00', CARD, 'Fun', 'Open-air concert', 46),
  spent('2026-08-22', '14:10', CARD, 'Shopping', 'Rain jacket', 118),
  spent('2026-08-23', '10:30', DAILY, GROCERIES, 'Corner grocer', 52.4),
];

const secondCycle = [
  ...payday('2026-08-25'),
  spent('2026-08-27', '08:15', CARD, 'Transport', 'City transit pass', 42),
  spent('2026-08-29', '10:35', DAILY, GROCERIES, 'Green Basket', 82.15),
  moved('2026-08-30', DAILY, 'Cash', 'Cash machine', 60),
  got('2026-08-31', 'Emergency', 'Interest', 'Interest', 5.6),
  spent('2026-08-31', '19:40', CARD, EATING_OUT, 'Olive Yard', 38.5),
  spent('2026-09-03', '18:05', CARD, 'Other', 'Birthday card and stamps', 8.2, {
    tags: ['birthday'],
  }),
  spent('2026-09-05', '11:00', DAILY, GROCERIES, 'Green Basket', 69.7),
  {
    kind: 'iou',
    direction: 'owed-to-me',
    occurredOn: '2026-09-10',
    account: DAILY,
    note: 'Lent for the deposit',
    people: [{ ref: 'priya', person: 'Priya', amount: usd(90) }],
  },
  spent('2026-09-11', '20:30', CARD, 'Fun', 'Board game night', 27),
  spent('2026-09-12', '10:45', DAILY, GROCERIES, 'Corner grocer', 61.35),
  spent('2026-09-13', '13:10', 'Cash', EATING_OUT, 'Taco stand', 11),
  moved('2026-09-14', DAILY, CARD, 'Card payment', 320),
  spent('2026-09-16', '16:20', CARD, 'Shopping', 'Kitchen scales', 34.9),
  spent('2026-09-18', '19:25', CARD, EATING_OUT, 'Lucky Noodle', 27.4),
  spent('2026-09-19', '10:30', DAILY, GROCERIES, 'Green Basket', 77.6),
  spent('2026-09-20', '09:30', CARD, 'Transport', 'Bike service', 36),
  spent('2026-09-22', '17:50', CARD, 'Health', 'Harbour pharmacy', 21.3),
];

const thisCycle = [
  ...payday('2026-09-25'),
  spent('2026-09-26', '10:30', DAILY, GROCERIES, 'Green Basket', 78.4),
  spent('2026-09-27', '09:10', CARD, 'Transport', 'City transit pass', 42),
  spent('2026-09-28', '19:30', CARD, EATING_OUT, 'Lucky Noodle', 26.8),
  moved('2026-09-29', DAILY, 'Cash', 'Cash machine', 80),
  got('2026-09-30', 'Emergency', 'Interest', 'Interest', 6.2),
  spent('2026-09-30', '08:05', 'Cash', EATING_OUT, 'Bean Street Coffee', 4.5),
  spent('2026-10-02', '20:45', CARD, 'Fun', 'Lantern Cinema', 19.5),
  spent('2026-10-03', '10:50', DAILY, GROCERIES, 'Corner grocer', 64.15),
  {
    kind: 'iou',
    direction: 'owed-to-me',
    occurredOn: '2026-10-03',
    account: CARD,
    note: 'Dinner at Olive Yard',
    people: [
      { person: 'Maya', amount: usd(31), dueOn: '2026-10-20' },
      { person: 'Jonas', amount: usd(31) },
    ],
    ownShare: { amount: usd(31), category: EATING_OUT },
  },
  {
    kind: 'iou_payment',
    occurredOn: '2026-10-04',
    account: DAILY,
    note: 'First part back',
    settles: [{ iou: 'priya', amount: usd(35) }],
  },
  got('2026-10-04', 'Cash', 'Other income', 'Sold old bike lights', 25),
  spent('2026-10-05', '12:40', CARD, EATING_OUT, 'Fern Street Bakery', 13.6),
  spent('2026-10-06', '18:10', CARD, 'Transport', 'Late train home', 14.2),
  got('2026-10-07', CARD, 'Refunds', 'Rain jacket, partial refund', 38),
  {
    kind: 'iou',
    direction: 'owed-by-me',
    occurredOn: '2026-10-08',
    account: 'Cash',
    note: 'Market, card reader was down',
    people: [{ person: 'Theo', amount: usd(40), dueOn: '2026-10-19' }],
  },
  spent('2026-10-08', '19:55', CARD, EATING_OUT, 'Lucky Noodle', 29.9),
  moved('2026-10-09', 'Holiday', DAILY, 'For the coast weekend', 180, {
    ref: 'coast money',
  }),
  spent('2026-10-09', '21:05', DAILY, 'Travel', 'Coast weekend, trains', 215, {
    ref: 'coast trains',
    tags: ['coast'],
  }),
  shared('2026-10-10', '11:20', CARD, 'Green Basket, big shop', [
    [GROCERIES, 86.3],
    ['Shopping', 24.75],
    ['Health', 9.4],
  ]),
  spent('2026-10-11', '13:15', 'Cash', EATING_OUT, 'Taco stand', 12),
  spent('2026-10-11', '16:40', CARD, 'Shopping', 'Paper & Pine Books', 42.9),
  spent('2026-10-12', '18:30', CARD, 'Other', 'Birthday flowers', 26, {
    tags: ['birthday'],
  }),
  spent('2026-10-12', '20:10', CARD, 'Transport', 'Cab, last bus missed', 17.6),
  spent('2026-10-13', '17:25', CARD, 'Health', 'Harbour pharmacy', 12.35),
  moved('2026-10-14', DAILY, CARD, 'Card payment', 300),
  spent('2026-10-14', '19:20', CARD, EATING_OUT, 'Olive Yard', 34.2),
  spent('2026-10-15', '08:10', 'Cash', EATING_OUT, 'Bean Street Coffee', 4.5),
  spent('2026-10-15', '12:35', DAILY, GROCERIES, 'Corner grocer', 18.7),
  spent('2026-10-15', '13:50', CARD, 'Fun', 'Museum ticket', 14),
];

/** In time order, so a balance can be followed through the months. */
const transactions = [
  ...firstCycle,
  ...secondCycle,
  ...thisCycle,
  ...billEntries,
].sort((a, b) => a.occurredOn.localeCompare(b.occurredOn));

const START = '2026-07-24';
const openings = {
  [DAILY]: 640,
  Cash: 35,
  [CARD]: -410,
  Emergency: 4150,
  Holiday: 620,
};
const account = (name, more) => ({
  name,
  currency: 'USD',
  openedOn: START,
  openingBalance: usd(openings[name]),
  ...more,
});

/** What an entry changes in one account, in cents. */
function effect(entry, name) {
  const cents = (money) => money.amountMinor;
  const sum = (items) => items.reduce((n, i) => n + cents(i.amount), 0);
  switch (entry.kind) {
    case 'transfer':
      return (
        (entry.to === name ? cents(entry.sent) : 0) -
        (entry.from === name ? cents(entry.sent) : 0)
      );
    case 'iou': {
      if (entry.account !== name) return 0;
      const own = entry.ownShare === undefined ? [] : [entry.ownShare];
      const total = sum([...entry.people, ...own]);
      return entry.direction === 'owed-to-me' ? -total : total;
    }
    case 'iou_payment':
      return entry.account === name ? sum(entry.settles) : 0;
    default:
      if (entry.account !== name) return 0;
      return entry.kind === 'income'
        ? cents(entry.amount)
        : -cents(entry.amount);
  }
}

/** A check against the bank that found no difference. */
function reconciled(name, on) {
  const balance = {
    currency: 'USD',
    amountMinor: transactions
      .filter((entry) => entry.occurredOn <= on)
      .reduce(
        (n, entry) => n + effect(entry, name),
        usd(openings[name]).amountMinor,
      ),
  };
  return { account: name, on, stated: balance, computed: balance };
}

const budget = (name, target, amount, more) => ({
  name,
  target:
    typeof target === 'string'
      ? { kind: 'category', category: target }
      : target,
  startedOn: START,
  amounts: [{ from: START, amount: usd(amount) }],
  ...more,
});

export const demoBundle = {
  format: 'allotr.bundle',
  version: 1,
  settings: {
    locale: 'en-US',
    timeZone: 'UTC',
    defaultCurrency: 'USD',
    paydayRule: 'fixed',
    paydayDay: 25,
  },
  categories: [
    { name: 'Travel', kind: 'expense', colour: 'series-3', icon: 'plane' },
    { name: 'Refunds', kind: 'income', incomeClass: 'refund', icon: 'repeat' },
  ],
  accounts: [
    account(DAILY, { icon: 'landmark', subtype: 'Checking' }),
    account('Cash', { icon: 'wallet' }),
    account(CARD, {
      kind: 'liability',
      icon: 'credit-card',
      creditLimit: usd(2500),
      dueDay: 14,
      minPayment: usd(35),
    }),
    account('Emergency', { budgetGroup: 'off', icon: 'umbrella' }),
    account('Holiday', {
      budgetGroup: 'off',
      icon: 'plane',
      poolMoves: [{ on: START, pool: 'Trips' }],
    }),
  ],
  pools: [
    { name: 'Budget', kind: 'spending', defaultFor: 'on' },
    { name: 'Savings', kind: 'savings', defaultFor: 'off' },
    { name: 'Trips', kind: 'savings', colour: 'series-3', icon: 'plane' },
  ],
  transactions,
  bills: bills.map(({ name, dueDay, category, amount, account: from }) => ({
    name,
    dueDay,
    category,
    account: from ?? DAILY,
    amount: usd(amount),
    payments: dueDates[name].map((dueOn) => ({
      dueOn,
      paidOn: dueOn,
      transaction: billRef(name, dueOn),
      recorded: true,
    })),
  })),
  budgets: [
    budget('Groceries', GROCERIES, 380),
    // Over, by the middle of October.
    budget('Eating out', EATING_OUT, 140),
    // Close to its limit.
    budget('Transport', 'Transport', 80),
    budget('Shopping', 'Shopping', 120),
    budget('Fun', 'Fun', 90),
    budget('Health', 'Health', 50),
    budget('Travel', 'Travel', 40, { mode: 'set-aside' }),
    budget('Birthdays', { kind: 'tag', tag: 'birthday' }, 20, {
      mode: 'set-aside',
    }),
    budget('Buffer', { kind: 'buffer' }, 40),
  ],
  coverOrder: [
    { budget: 'Buffer' },
    'free',
    { budget: 'Shopping' },
    { budget: 'Fun' },
    { budget: 'Groceries' },
    { budget: 'Travel' },
    { budget: 'Birthdays' },
    { budget: 'Health' },
    { budget: 'Transport' },
    { budget: 'Eating out' },
  ],
  withdrawalLinks: [
    { withdrawal: 'coast money', expense: 'coast trains', amount: usd(180) },
  ],
  // The card and Holiday have never been checked, and Emergency not lately.
  reconciliations: [
    reconciled('Emergency', '2026-08-20'),
    reconciled(DAILY, '2026-10-10'),
    reconciled('Cash', '2026-10-11'),
  ],
};

/** A pool or an account by name, a target and a date. */
const demoGoals = [
  { name: 'Three months of costs', account: 'Emergency', target: 9000 },
  {
    name: 'Mountain hut week',
    pool: 'Trips',
    target: 1500,
    targetOn: '2027-06-01',
  },
];

/**
 * Fills the empty ledger of a page whose plugin has started. `currency` writes
 * the same figures in another one.
 */
export async function seedDemo(page, { currency = 'USD', theme } = {}) {
  const [bundle, goals] = JSON.parse(
    JSON.stringify([demoBundle, demoGoals]).replaceAll(
      '"USD"',
      JSON.stringify(currency),
    ),
  );
  await page.evaluate(
    async ({ bundle, goals, currency, appearance }) => {
      const runtime = await window.plugin.getRuntime();
      const call = async (method, path, body) => {
        const response = await runtime.fetch(path, {
          method,
          headers: {
            'content-type': 'application/json',
            'x-allotr-client': 'web',
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
        const text = await response.text();
        if (!response.ok) throw new Error(`${method} ${path}: ${text}`);
        return text === '' ? undefined : JSON.parse(text);
      };
      await call('POST', '/v1/import', bundle);
      if (appearance !== undefined)
        await call('PUT', '/v1/settings/appearance', {
          ...(await call('GET', '/v1/settings/appearance')),
          ...appearance,
        });
      const [{ accounts }, { pools }] = await Promise.all([
        call('GET', '/v1/accounts'),
        call('GET', '/v1/pools'),
      ]);
      const idOf = (list, name) => list.find((item) => item.name === name).id;
      for (const { account, pool, target, ...goal } of goals)
        await call('POST', '/v1/goals', {
          ...goal,
          ...(account === undefined
            ? { poolId: idOf(pools, pool) }
            : { accountId: idOf(accounts, account) }),
          target: { amountMinor: target * 100, currency },
        });
      // The plugin's own reminder job, which found an empty ledger at the start.
      await window.plugin.schedulerTick();
    },
    { bundle, goals, currency, appearance: theme },
  );
}

// --- the page ---------------------------------------------------------------

/** Waits until nothing loads and nothing moves. */
async function settle(page) {
  await page.evaluate(async () => {
    const frame = () => new Promise((done) => requestAnimationFrame(done));
    const root = document.querySelector('.allotr-host').shadowRoot;
    const busy = () => {
      const client = window.plugin.runtime.shared.queryClient;
      return (
        client === undefined ||
        client.isFetching() + client.isMutating() > 0 ||
        root.getAnimations().some((a) => {
          const { iterations } = a.effect.getComputedTiming();
          return a.playState === 'running' && iterations !== Infinity;
        })
      );
    };
    const giveUp = performance.now() + 8000;
    // Quiet for several frames in a row: data that arrived still has to be
    // drawn, and a chart measures itself after that.
    for (let quiet = 0; quiet < 5; quiet = busy() ? 0 : quiet + 1) {
      if (performance.now() > giveUp)
        throw new Error('the page is still loading or moving after 8 s');
      await frame();
    }
    await document.fonts.ready;
  });
}

/**
 * Opens the built plugin with the demo ledger on its Dashboard.
 *
 * `app` is a locator for the app inside its shadow root, overlays included.
 * `go('reports/calendar')` follows the app's own links (`dashboard`, then
 * the paths without the first slash); `press(locator)` taps on a touch page
 * and clicks elsewhere; `settle()` waits until data and motion are done.
 * `page.logs` collects the console and page errors. `reducedMotion` turns the
 * motion off, `now` moves the clock, `seed: false` leaves the ledger empty,
 * `cube` is the cube size chosen on this device, `currency` is the ledger's,
 * and `theme` picks a scheme's theme, such as `{ dark: 'nord' }`.
 */
export async function openDemo(
  browser,
  {
    width = 1440,
    height = 900,
    scheme = 'dark',
    touch = false,
    platform = touch ? 'ios' : 'desktop',
    reducedMotion = false,
    now = DEMO_NOW,
    seed = true,
    cube = 8,
    currency = 'USD',
    theme,
  } = {},
) {
  const { page, context } = await newHarnessPage(browser, {
    viewport: { width, height },
    query: `?platform=${platform}`,
    context: {
      locale: 'en-US',
      timezoneId: 'UTC',
      colorScheme: scheme,
      reducedMotion: reducedMotion ? 'reduce' : 'no-preference',
      ...(touch ? { hasTouch: true, isMobile: true } : {}),
    },
    now,
  });
  page.setDefaultTimeout(8000);
  if (cube !== 8)
    await page.evaluate((size) => {
      localStorage.setItem('allotr.cube', String(size));
    }, cube);
  await page.evaluate((dark) => {
    // Rows made at the same instant are listed by their id, so with the clock
    // standing still, random ids would shuffle them on every run.
    let made = 0;
    crypto.randomUUID = () =>
      `${(++made).toString(16).padStart(8, '0')}-0000-4000-8000-000000000000`;
    // Obsidian's own light or dark mode, which the app follows.
    document.body.classList.toggle('theme-dark', dark);
    document.body.classList.toggle('theme-light', !dark);
  }, scheme === 'dark');
  await startPlugin(page);
  if (seed) await seedDemo(page, { currency, theme });
  await page.evaluate(() => window.harness.clickRibbon());
  const app = page.locator('.allotr-host .ar');
  await app.locator('[data-slot=summary]').waitFor();

  const press = async (locator) => {
    await locator.waitFor();
    await still(page);
    await (touch ? locator.tap() : locator.click());
  };
  const go = async (path) => {
    const [screen, sub = 'all'] = path.split('/');
    const href = screen === 'dashboard' ? '/' : `/${screen}`;
    const frame = ['nav', 'settings', 'strip'].map(
      (slot) => `[data-slot=${slot}] a[href="${href}"]:visible`,
    );
    await press(app.locator(frame.join()).first());
    // A phone leaves cover order out of the strip; Budgets links to it.
    if (sub !== 'all')
      await press(app.locator(`a[href="${href}/${sub}"]:visible`).first());
    await settle(page);
  };
  await settle(page);
  return { page, context, app, go, press, settle: () => settle(page) };
}
