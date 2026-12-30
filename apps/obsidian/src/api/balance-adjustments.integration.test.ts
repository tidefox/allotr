import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { TestClient } from './testing/http-client.ts';
import { startWithTwoUsers, type TwoUsers } from './testing/users.ts';

// Balance adjustments (ADR 0043): reconciling posts the difference with no
// category; it moves balances and is never spending or income; it stays
// with its reconciliation through edits. All figures are made up.

type Money = { amountMinor: number; currency: string };
type Entry = {
  id: string;
  kind: string;
  categoryId: string | null;
  adjustment?: boolean;
  note: string | null;
  postings: { categoryId: string | null }[];
  withdrawalLinks: unknown[];
};
type Totals = {
  spent: Money;
  income: Money;
  net: Money;
  adjustments?: Money;
};
type Category = { id: string; name: string; kind: string };

const usd = (amountMinor: number): Money => ({ amountMinor, currency: 'USD' });

let h: TwoUsers;
let everyday: string;
let food: string;

beforeEach(async () => {
  h = await startWithTwoUsers({
    now: () => new Date('2026-03-15T12:00:00.000Z'),
  });
  everyday = (
    await post<{ id: string }>('/v1/accounts', {
      name: 'Everyday',
      kind: 'asset',
      currency: 'USD',
      openingBalance: usd(100_000),
      openedOn: '2026-03-01',
    })
  ).id;
  food = (
    await post<{ id: string }>('/v1/categories', {
      name: 'Snacks',
      kind: 'expense',
    })
  ).id;
});

afterEach(async () => {
  await h.close();
});

async function get<T>(path: string, client: TestClient = h.alice): Promise<T> {
  const response = await client.get(path);
  expect(response.status, JSON.stringify(response.body)).toBe(200);
  return response.body as T;
}

async function post<T>(
  path: string,
  body: unknown,
  client: TestClient = h.alice,
): Promise<T> {
  const response = await client.post(path, body);
  expect(response.status, JSON.stringify(response.body)).toBeLessThan(300);
  return response.body as T;
}

const spend = (amountMinor: number, extra: Record<string, unknown> = {}) =>
  post<Entry>('/v1/transactions', {
    kind: 'expense',
    accountId: everyday,
    amount: usd(amountMinor),
    categoryId: food,
    ...extra,
  });

/** Reconciles so that `difference` is posted. */
async function adjust(difference: number): Promise<Entry> {
  const { balance } = await get<{ balance: Money }>(`/v1/accounts/${everyday}`);
  const result = await post<{ adjustment: Entry }>(
    `/v1/accounts/${everyday}/reconcile`,
    { balance: usd(balance.amountMinor + difference), adjust: true },
  );
  return result.adjustment;
}

const reconciledOn = async (client: TestClient = h.alice) =>
  (
    await get<{
      accounts: { name: string; lastReconciledOn: string | null }[];
    }>('/v1/accounts', client)
  ).accounts.find((a) => a.name === 'Everyday')?.lastReconciledOn;

const categoryNames = async (client: TestClient = h.alice) =>
  (
    await get<{ categories: Category[] }>(
      '/v1/categories?includeMerged=true',
      client,
    )
  ).categories.map((c) => c.name);

/** What every report says the month's spending and income were. */
async function reports(client: TestClient = h.alice) {
  const [summary, list, cycles, payees, today, weekly, calendar] =
    await Promise.all([
      get<{
        spendingTotal: Money;
        incomeTotal: Money;
        otherInflowsTotal: Money;
        adjustmentsTotal?: Money;
      }>('/v1/reports/categories?period=month&month=2026-03', client),
      get<{ totals: { byCurrency: Totals[] } }>('/v1/transactions', client),
      get<{
        cycles: {
          spending: Money;
          income: Money;
          adjustments?: Money;
        }[];
      }>('/v1/cycles', client),
      get<{ currencies: { total: Money }[] }>(
        '/v1/reports/payees?period=month&month=2026-03',
        client,
      ),
      get<{
        spentToday: Money;
        paceSpent: Money;
        allocation: Record<string, Money> & {
          shareBp: Record<string, number>;
        };
      }>('/v1/today', client),
      get<{ spent: Money; adjustments?: Money }>(
        '/v1/insights/weekly-review',
        client,
      ),
      get<{ days: { date: string; spent: Money | null }[] }>(
        '/v1/reports/calendar?from=2026-03-01&to=2026-03-31',
        client,
      ),
    ]);
  const cycle = cycles.cycles.at(-1);
  return {
    spending: [
      summary.spendingTotal.amountMinor,
      list.totals.byCurrency[0]?.spent.amountMinor ?? 0,
      cycle?.spending.amountMinor,
      payees.currencies[0]?.total.amountMinor ?? 0,
      today.spentToday.amountMinor,
      today.paceSpent.amountMinor,
      today.allocation['spent']?.amountMinor,
      weekly.spent.amountMinor,
      calendar.days.reduce((sum, d) => sum + (d.spent?.amountMinor ?? 0), 0),
    ],
    income: [
      summary.incomeTotal.amountMinor + summary.otherInflowsTotal.amountMinor,
      list.totals.byCurrency[0]?.income.amountMinor ?? 0,
      cycle?.income.amountMinor,
    ],
    adjustments: [
      summary.adjustmentsTotal?.amountMinor,
      list.totals.byCurrency[0]?.adjustments?.amountMinor,
      cycle?.adjustments?.amountMinor,
      weekly.adjustments?.amountMinor,
    ],
    allocation: today.allocation,
  };
}

const all = <T>(value: T, count: number) =>
  Array.from({ length: count }, () => value);

async function edit(id: string, body: Record<string, unknown>) {
  return h.alice.post(`/v1/transactions/${id}/edit`, {
    kind: 'expense',
    accountId: everyday,
    occurredOn: '2026-03-15',
    ...body,
  });
}

async function edited(id: string, body: Record<string, unknown>) {
  const response = await edit(id, body);
  expect(response.status, JSON.stringify(response.body)).toBe(201);
  return (response.body as { replacement: Entry }).replacement;
}

describe('a balance adjustment', () => {
  it('has no category, and makes none', async () => {
    const before = await categoryNames();
    const entry = await adjust(-5_000);
    expect(entry).toMatchObject({ adjustment: true, categoryId: null });
    expect(entry.postings.map((p) => p.categoryId)).toEqual([null, null]);
    expect(await categoryNames()).toEqual(before);
  });

  it('is in no report as spending, and on its own line', async () => {
    await spend(1_200);
    await adjust(-5_000);
    const seen = await reports();
    expect(seen.spending).toEqual(all(1_200, 9));
    expect(seen.income).toEqual(all(0, 3));
    expect(seen.adjustments).toEqual(all(-5_000, 4));
    const { shareBp, ...parts } = seen.allocation;
    expect(parts['adjustments']).toEqual(usd(5_000));
    const { start, paycheck, carried, ...split } = parts;
    expect(
      Object.values(split).reduce((sum, m) => sum + m.amountMinor, 0),
    ).toBe(start?.amountMinor);
    expect(paycheck).toEqual(usd(0));
    expect(carried).toEqual(start);
    expect(Object.values(shareBp).reduce((a, b) => a + b, 0)).toBe(10_000);
  });

  it('is not income when the bank holds more', async () => {
    await spend(1_200);
    await adjust(700);
    const seen = await reports();
    expect(seen.spending).toEqual(all(1_200, 9));
    expect(seen.income).toEqual(all(0, 3));
    expect(seen.adjustments).toEqual(all(700, 4));
    expect(seen.allocation['adjustments']).toEqual(usd(-700));
  });

  it('is grouped under no category and is neither type', async () => {
    await spend(1_200);
    const entry = await adjust(-5_000);
    const list = await get<{
      groups: (Totals & { key: string | null; byCurrency: Totals[] })[];
      transactions: (Entry & { groupKeys: (string | null)[] })[];
    }>('/v1/transactions?group=category');
    expect(list.transactions.find((t) => t.id === entry.id)?.groupKeys).toEqual(
      [null],
    );
    expect(list.groups.find((g) => g.key === null)?.byCurrency).toMatchObject([
      { spent: usd(0), adjustments: usd(-5_000) },
    ]);
    const spent = await get<{ transactions: Entry[] }>(
      '/v1/transactions?type=expense',
    );
    expect(spent.transactions.map((t) => t.id)).not.toContain(entry.id);
  });

  it('is found by searching for its label, ignoring case', async () => {
    await spend(1_200, { note: 'Spare balance card' });
    const entry = await adjust(-5_000);
    const found = async (q: string) =>
      (
        await get<{ transactions: Entry[] }>(
          `/v1/transactions?q=${encodeURIComponent(q)}`,
        )
      ).transactions.map((t) => t.id);
    for (const q of ['adjustment', 'ADJUST', 'Balance adjustment']) {
      expect(await found(q)).toEqual([entry.id]);
    }
    // A note that says the same is found along with it.
    expect(await found('balance')).toHaveLength(2);
    expect(await found('groceries')).toEqual([]);
  });

  it('keeps its reconciliation when its note is edited', async () => {
    const entry = await adjust(-5_000);
    const next = await edited(entry.id, {
      amount: usd(5_000),
      note: 'Coins, probably',
    });
    expect(next).toMatchObject({ adjustment: true, categoryId: null });
    expect(await reconciledOn()).toBe('2026-03-15');
    expect((await reports()).spending).toEqual(all(0, 9));
    const first = await get<Entry>(`/v1/transactions/${entry.id}`);
    expect(first.adjustment).toBe(true);
  });

  it('becomes an ordinary entry when given a category, still reconciled', async () => {
    const entry = await adjust(-5_000);
    const next = await edited(entry.id, {
      amount: usd(5_000),
      categoryId: food,
    });
    expect(next.adjustment).toBeUndefined();
    expect(next.categoryId).toBe(food);
    expect(await reconciledOn()).toBe('2026-03-15');
    const seen = await reports();
    expect(seen.spending).toEqual(all(5_000, 9));
    expect(seen.adjustments).toEqual(all(undefined, 4));

    // Going back to the adjustment makes it one again.
    const back = await post<{ replacement: Entry }>(
      `/v1/transactions/${entry.id}/revert`,
      undefined,
    );
    expect(back.replacement).toMatchObject({ adjustment: true });
    expect(await reconciledOn()).toBe('2026-03-15');
    expect((await reports()).spending).toEqual(all(0, 9));
    // And to the explained version, ordinary again.
    const again = await post<{ replacement: Entry }>(
      `/v1/transactions/${next.id}/revert`,
      undefined,
    );
    expect(again.replacement.adjustment).toBeUndefined();
    expect(await reconciledOn()).toBe('2026-03-15');
    expect((await reports()).spending).toEqual(all(5_000, 9));
  });

  it('needs a category to change its amount, which takes the reconciliation back', async () => {
    const entry = await adjust(-5_000);
    const refused = await edit(entry.id, { amount: usd(4_000) });
    expect(refused.status).toBe(400);
    expect(refused.body).toMatchObject({ code: 'adjustment_needs_category' });
    await edited(entry.id, { amount: usd(4_000), categoryId: food });
    expect(await reconciledOn()).toBeNull();
    expect((await reports()).spending).toEqual(all(4_000, 9));

    await post(`/v1/transactions/${entry.id}/revert`, undefined);
    expect(await reconciledOn()).toBe('2026-03-15');
  });

  it('is taken back by deleting it and returns when restored', async () => {
    const entry = await adjust(-5_000);
    await post(`/v1/transactions/${entry.id}/reverse`, {});
    expect(await reconciledOn()).toBeNull();
    const copy = await post<Entry>(
      `/v1/transactions/${entry.id}/restore`,
      undefined,
    );
    expect(copy).toMatchObject({ adjustment: true, categoryId: null });
    expect(await reconciledOn()).toBe('2026-03-15');
    expect((await reports()).spending).toEqual(all(0, 9));
  });

  it('cannot pay a bill or be split with people', async () => {
    const entry = await adjust(-5_000);
    const convert = await h.alice.post(`/v1/ious/from/${entry.id}`, {
      people: [{ person: 'Robin', amount: usd(100) }],
    });
    expect(convert.status).toBe(409);
  });
});

describe('a ledger that filed adjustments under a category', () => {
  const bundle = {
    format: 'allotr.bundle',
    version: 1,
    categories: [
      { name: 'Unrecorded', kind: 'expense', isPaycheck: false },
      { name: 'Unrecorded income', kind: 'income', isPaycheck: false },
    ],
    accounts: [
      {
        name: 'Everyday',
        kind: 'asset',
        currency: 'USD',
        budgetGroup: 'on',
        openingBalance: usd(100_000),
        openedOn: '2026-03-01',
      },
    ],
    transactions: [
      {
        kind: 'expense',
        ref: 'a',
        account: 'Everyday',
        amount: usd(5_000),
        category: 'Unrecorded',
        occurredOn: '2026-03-15',
      },
      {
        kind: 'income',
        ref: 'b',
        account: 'Everyday',
        amount: usd(700),
        category: 'Unrecorded income',
        occurredOn: '2026-03-15',
      },
    ],
    reconciliations: [
      {
        account: 'Everyday',
        on: '2026-03-15',
        stated: usd(95_000),
        computed: usd(100_000),
        adjustment: 'a',
      },
      {
        account: 'Everyday',
        on: '2026-03-15',
        stated: usd(95_700),
        computed: usd(95_000),
        adjustment: 'b',
      },
    ],
  };

  it('counts them as adjustments and lists neither category', async () => {
    await post('/v1/import', bundle, h.bob);
    const list = await get<{ transactions: Entry[] }>(
      '/v1/transactions?type=expense',
      h.bob,
    );
    expect(list.transactions).toEqual([]);
    expect(await categoryNames(h.bob)).not.toContain('Unrecorded');
    expect(await categoryNames(h.bob)).not.toContain('Unrecorded income');
    const exported = await get<{
      categories: { name: string }[];
      transactions: { kind: string; category?: string }[];
    }>('/v1/export?format=json', h.bob);
    expect(exported.categories.map((c) => c.name)).not.toContain('Unrecorded');
    expect(exported.transactions.map((t) => t.category)).toEqual([
      undefined,
      undefined,
    ]);
  });

  it('keeps a category that anything else uses', async () => {
    await post(
      '/v1/import',
      {
        ...bundle,
        transactions: [
          ...bundle.transactions,
          {
            kind: 'expense',
            account: 'Everyday',
            amount: usd(100),
            category: 'Unrecorded',
            occurredOn: '2026-03-15',
          },
        ],
      },
      h.bob,
    );
    expect(await categoryNames(h.bob)).toContain('Unrecorded');
    expect(await categoryNames(h.bob)).not.toContain('Unrecorded income');
  });

  it('refuses an entry without a category that nothing reconciles', async () => {
    const response = await h.bob.post('/v1/import', {
      ...bundle,
      transactions: [
        ...bundle.transactions,
        {
          ref: 'c',
          kind: 'expense',
          account: 'Everyday',
          amount: usd(100),
          occurredOn: '2026-03-15',
        },
      ],
    });
    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({
      errors: [
        {
          path: '/transactions/2/category',
          message: 'Give either category or lines.',
        },
      ],
    });
  });
});

describe('exports', () => {
  it('round-trips adjustments and explained reconciliations', async () => {
    const card = await post<{ id: string }>('/v1/accounts', {
      name: 'Card',
      kind: 'liability',
      currency: 'USD',
      openingBalance: usd(-20_000),
      openedOn: '2026-03-01',
    });
    await spend(1_200);
    await adjust(-5_000);
    const second = await post<{ adjustment: Entry }>(
      `/v1/accounts/${card.id}/reconcile`,
      { balance: usd(-21_000), adjust: true },
    );
    await edited(second.adjustment.id, {
      accountId: card.id,
      amount: usd(1_000),
      categoryId: food,
    });

    const bundle = await get<{
      transactions: { category?: string; ref?: string }[];
      reconciliations: { adjustment?: string; explained?: boolean }[];
    }>('/v1/export?format=json');
    expect(bundle.reconciliations.filter((r) => r.explained)).toHaveLength(1);
    expect(bundle.reconciliations.filter((r) => r.adjustment)).toHaveLength(1);

    await post('/v1/import', bundle, h.bob);
    const theirs = await get<{
      accounts: { lastReconciledOn: string | null }[];
    }>('/v1/accounts', h.bob);
    expect(theirs.accounts.map((a) => a.lastReconciledOn)).toEqual([
      '2026-03-15',
      '2026-03-15',
    ]);
    const mine = await reports();
    const other = await reports(h.bob);
    expect(other.spending).toEqual(mine.spending);
    expect(other.adjustments).toEqual(mine.adjustments);

    const csv = await h.alice.get('/v1/export?format=csv');
    expect(csv.body).toContain('Balance adjustment');
    const beancount = await h.alice.get('/v1/export?format=beancount');
    expect(beancount.body).toContain('Equity:Balance-Adjustments');
    expect(beancount.body).toContain('* "Balance adjustment"');
  });
});
