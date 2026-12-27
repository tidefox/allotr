import type { ParsedLineView } from '@allotr/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { TestClient } from './testing/http-client.ts';
import { startWithTwoUsers, type TwoUsers } from './testing/users.ts';

// The command line's parser through the API, against real SQLite and
// migrations (FR-I1). All names and amounts are made up. What each line
// means is in testdata/golden/parser; this is about the user's own names,
// settings and history, and that a ready line can be recorded.

let two: TwoUsers;
let alice: TestClient;
let ids: Record<
  'main' | 'card' | 'savings' | 'wallet' | 'groceries' | 'eatingOut',
  string
>;

// 23:30 on the 15th in UTC is the 16th in Berlin.
const now = () => new Date('2026-10-15T23:30:00.000Z');
const usd = (amountMinor: number) => ({ amountMinor, currency: 'USD' });

const post = async (path: string, body: unknown): Promise<unknown> => {
  const response = await alice.post(path, body);
  expect(response, JSON.stringify(response.body)).toMatchObject({
    status: 201,
  });
  return response.body;
};

const parse = async (
  line: string,
  options: { account?: string; client?: TestClient } = {},
): Promise<ParsedLineView> => {
  const query = new URLSearchParams({ line });
  if (options.account !== undefined) {
    query.set('defaultAccountId', options.account);
  }
  const client = options.client ?? alice;
  const response = await client.get(`/v1/parse?${query.toString()}`);
  expect(response.status).toBe(200);
  return response.body as ParsedLineView;
};

const spend = (note: string, categoryId: string, accountId: string) =>
  post('/v1/transactions', {
    kind: 'expense',
    accountId,
    amount: usd(840),
    categoryId,
    note,
  }) as Promise<{ id: string }>;

beforeEach(async () => {
  two = await startWithTwoUsers({ now });
  ({ alice } = two);
  const account = async (name: string, currency = 'USD') =>
    ((await post('/v1/accounts', { name, currency })) as { id: string }).id;
  const { body } = await alice.get('/v1/categories');
  const { categories } = body as { categories: { id: string; name: string }[] };
  const category = (name: string) =>
    categories.find((c) => c.name === name)?.id ?? '';
  ids = {
    main: await account('Main'),
    card: await account('Daily Card'),
    savings: await account('Savings'),
    wallet: await account('Euro Wallet', 'EUR'),
    groceries: category('Groceries'),
    eatingOut: category('Eating out'),
  };
  await post('/v1/tags', { name: 'Trip' });
});

afterEach(() => two.close());

describe('GET /v1/parse', () => {
  it('reads a line against the user’s names, day and currency', async () => {
    await alice.patch('/v1/settings/ledger', { timeZone: 'Europe/Berlin' });
    expect(await parse('-12.50 groc @card #trip // market')).toMatchObject({
      status: 'ready',
      form: 'entry',
      kind: 'expense',
      amount: usd(1250),
      account: { id: ids.card, match: 'last-word' },
      category: { id: ids.groceries, name: 'Groceries', match: 'prefix' },
      date: '2026-10-16',
      tags: [{ name: 'Trip' }],
      note: 'market',
      lastUsed: null,
    });
  });

  it('uses the default account it is given, and asks without one', async () => {
    expect(await parse('-5 groceries')).toMatchObject({
      status: 'incomplete',
      missing: ['account'],
    });
    const line = await parse('-5 groceries', { account: ids.wallet });
    expect(line).toMatchObject({
      status: 'ready',
      amount: { amountMinor: 500, currency: 'EUR' },
      account: { id: ids.wallet, match: 'default' },
    });
  });

  it('follows the entry-time setting', async () => {
    const line = '-5 groceries 08:15';
    expect(await parse(line, { account: ids.main })).toMatchObject({
      time: null,
      notices: ['time-dropped'],
    });
    await alice.patch('/v1/settings/ledger', { entryTimes: 'prefill-now' });
    expect(await parse(line, { account: ids.main })).toMatchObject({
      time: '08:15',
      notices: [],
    });
    expect(await parse('-5 groceries', { account: ids.main })).toMatchObject({
      time: '23:30',
    });
  });

  it('knows the people of earlier IOUs', async () => {
    await post('/v1/ious', {
      direction: 'owed-to-me',
      accountId: ids.main,
      people: [{ person: 'Priya', amount: usd(500) }],
    });
    const { people } = await parse('-60 eating out owe:priya 20 owe:mo 5');
    expect(people).toMatchObject([
      { name: 'Priya', known: true },
      { name: 'mo', known: false, suggestion: null },
    ]);
  });

  it('leaves out archived accounts and merged categories', async () => {
    await alice.post(`/v1/accounts/${ids.savings}/archive`);
    await alice.delete(
      `/v1/categories/${ids.eatingOut}?mergeInto=${ids.groceries}`,
    );
    const { problems } = await parse('-5 eating out @savings');
    expect(problems.map(({ code }) => code)).toEqual([
      'unknown-category',
      'unknown-account',
    ]);
  });

  it('answers a default account that cannot be used', async () => {
    const get = (id: string) =>
      alice.get(`/v1/parse?line=-5&defaultAccountId=${id}`);
    expect(await get('nope')).toMatchObject({
      status: 404,
      body: { code: 'account_not_found' },
    });
    await alice.post(`/v1/accounts/${ids.savings}/archive`);
    expect(await get(ids.savings)).toMatchObject({
      status: 409,
      body: { code: 'account_archived' },
    });
  });

  it('keeps every user’s names and history apart', async () => {
    await spend('Corner Bakery', ids.eatingOut, ids.card);
    const line = await parse('-5 corner bakery @card', { client: two.bob });
    expect(line).toMatchObject({ account: null, lastUsed: null });
    const other = await two.bob.get(
      `/v1/parse?line=-5&defaultAccountId=${ids.main}`,
    );
    expect(other.status).toBe(404);
  });

  it('refuses a request without a line or with an endless one', async () => {
    expect((await alice.get('/v1/parse')).status).toBe(400);
    const long = 'x'.repeat(10_001);
    expect((await alice.get(`/v1/parse?line=${long}`)).status).toBe(400);
    expect(await parse('')).toMatchObject({ status: 'empty' });
  });

  it('never writes', async () => {
    await spend('Corner Bakery', ids.eatingOut, ids.card);
    const count = async () => {
      const { body } = await alice.get('/v1/export?format=json');
      return JSON.stringify({ ...(body as object), exportedAt: null });
    };
    const before = await count();
    await parse('-60 eating out owe:new 20 #newtag', { account: ids.main });
    await parse('-5 corner bakery');
    expect(await count()).toBe(before);
  });
});

describe('lastUsed', () => {
  it('offers how a payee was filed, without using it', async () => {
    await spend('Corner Bakery', ids.groceries, ids.main);
    await spend('Corner Bakery', ids.eatingOut, ids.card);
    const line = await parse('-8.40 corner bak');
    expect(line).toMatchObject({
      status: 'invalid',
      category: null,
      account: null,
      unknown: [{ text: 'corner bak' }],
      lastUsed: {
        text: 'corner bak',
        note: 'Corner Bakery',
        match: 'prefix',
        category: { id: ids.eatingOut, name: 'Eating out' },
        account: { id: ids.card, name: 'Daily Card' },
        on: '2026-10-15',
      },
    });
    expect((await parse('+5 corner bakery')).lastUsed).toBeNull();
  });

  it('forgets an undone entry at once', async () => {
    await spend('Corner Bakery', ids.groceries, ids.main);
    const { id } = await spend('Corner Bakery', ids.eatingOut, ids.card);
    expect((await parse('-5 corner bakery')).lastUsed).toMatchObject({
      category: { id: ids.eatingOut },
    });
    await alice.post(`/v1/transactions/${id}/reverse`);
    expect((await parse('-5 corner bakery')).lastUsed).toMatchObject({
      category: { id: ids.groceries },
    });
  });

  it('names what can be used now', async () => {
    await spend('Corner Bakery', ids.eatingOut, ids.card);
    await alice.delete(
      `/v1/categories/${ids.eatingOut}?mergeInto=${ids.groceries}`,
    );
    await alice.post(`/v1/accounts/${ids.card}/archive`, {
      settle: { method: 'write_off' },
    });
    expect((await parse('-5 corner bakery')).lastUsed).toMatchObject({
      category: { id: ids.groceries, name: 'Groceries' },
      account: null,
    });
  });
});

// `ready` is a promise: the fields, sent as they are, make an entry.
describe('a ready line', () => {
  const body = (line: ParsedLineView): { path: string; body: unknown } => {
    const { amount, account, toAccount, category, people, ownShare } = line;
    const common = {
      occurredOn: line.date,
      ...(line.note === null ? {} : { note: line.note }),
      tagIds: line.tags.map(({ id }) => id),
    };
    const time = line.time === null ? {} : { occurredTime: line.time };
    if (line.kind === 'transfer') {
      return {
        path: '/v1/transactions',
        body: {
          kind: 'transfer',
          fromAccountId: account?.id,
          toAccountId: toAccount?.id,
          sent: amount,
          ...(line.received === null ? {} : { received: line.received }),
          ...common,
        },
      };
    }
    if (people.length > 0) {
      const own = ownShare?.amountMinor === 0 ? null : ownShare;
      return {
        path: '/v1/ious',
        body: {
          direction: 'owed-to-me',
          accountId: account?.id,
          people: people.map((p) => ({ person: p.name, amount: p.amount })),
          ...(own === null
            ? {}
            : { ownShare: { amount: own, categoryId: category?.id } }),
          ...common,
        },
      };
    }
    return {
      path: '/v1/transactions',
      body: {
        kind: line.kind,
        accountId: account?.id,
        amount,
        ...(line.foreignAmount === null
          ? {}
          : { foreignAmount: line.foreignAmount }),
        ...(category === null
          ? {
              lines: line.lines.map((l) => ({
                categoryId: l.category?.id,
                amount: l.amount,
              })),
            }
          : { categoryId: category.id }),
        ...(line.kind === 'expense' ? { funding: line.funding } : {}),
        ...common,
        ...time,
      },
    };
  };

  it.each([
    '-12.50 groceries',
    '-1,234.50 groceries @card 28/08 08:15 !outside #trip // for the house',
    '+4000 paycheck',
    '-45 EUR groceries @card 49.20',
    '-45 eur groceries @euro-wallet',
    '-80 groceries 60 eating out 20',
    '+4100 paycheck 4000 other income 100',
    '-60 eating out @card 28/08 #trip owe:alex 30 owe:sam 10 // dinner',
    '-60 eating out owe:alex 60',
    '=300 main>card 28/08',
    '=100 card>euro-wallet 91.50',
  ])('%j can be recorded', async (line) => {
    await alice.patch('/v1/settings/ledger', { entryTimes: 'optional' });
    const parsed = await parse(line, { account: ids.main });
    expect(parsed).toMatchObject({ status: 'ready' });
    const request = body(parsed);
    await post(request.path, request.body);
  });
});
