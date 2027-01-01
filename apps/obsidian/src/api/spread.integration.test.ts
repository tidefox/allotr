import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { TestClient } from './testing/http-client.ts';
import { startWithTwoUsers, type TwoUsers } from './testing/users.ts';

// Spread spending (ADR 0054) through the API against real SQLite and
// migrations. All names and amounts are made up.

type Money = { amountMinor: number; currency: string };
type Posting = { categoryId: string | null; amount: Money; spread?: true };
type Entry = { id: string; postings: Posting[] };
type Today = Record<
  | 'todayAllowance'
  | 'leftToday'
  | 'spentToday'
  | 'spreadToday'
  | 'cycleSpent'
  | 'cycleSpread'
  | 'paceSpent',
  Money
>;

const usd = (amountMinor: number): Money => ({ amountMinor, currency: 'USD' });
const now = () => new Date('2026-04-10T12:00:00.000Z');

let h: TwoUsers;
let account: string;
let food: string;
let groceries: string;
let shopping: string;

async function idOf(client: TestClient, name: string): Promise<string> {
  const { body } = await client.get('/v1/categories');
  const found = (
    body as { categories: { id: string; name: string }[] }
  ).categories.find((c) => c.name === name);
  if (found === undefined) throw new Error(`no category ${name}`);
  return found.id;
}

async function ok<T>(
  response: Promise<{ status: number; body: unknown }>,
): Promise<T> {
  const { status, body } = await response;
  expect(status, JSON.stringify(body)).toBeLessThan(300);
  return body as T;
}

const setSpread = (id: string, spread: boolean | null) =>
  ok(h.alice.patch(`/v1/categories/${id}`, { spread }));

const spend = (amountMinor: number, extra: object) =>
  ok<Entry>(
    h.alice.post('/v1/transactions', {
      kind: 'expense',
      accountId: account,
      amount: usd(amountMinor),
      ...extra,
    }),
  );

const today = (client = h.alice) => ok<Today>(client.get('/v1/today'));

const spreadIn = (entry: Entry) =>
  entry.postings.filter((p) => p.spread === true).map((p) => p.categoryId);

beforeEach(async () => {
  h = await startWithTwoUsers({ now });
  await h.db
    .updateTable('users')
    .set({ created_at: '2026-04-01T12:00:00.000Z' })
    .execute();
  account = (
    await ok<{ id: string }>(
      h.alice.post('/v1/accounts', {
        name: 'Wallet',
        currency: 'USD',
        openingBalance: usd(660_000),
      }),
    )
  ).id;
  food = await idOf(h.alice, 'Food');
  groceries = await idOf(h.alice, 'Groceries');
  shopping = await idOf(h.alice, 'Shopping');
});

afterEach(async () => {
  await h.close();
});

describe('a category that spreads', () => {
  it('spreads its entries, and its subcategories follow it', async () => {
    const { id } = await spend(1_000, { categoryId: groceries });
    const now = async () =>
      spreadIn(await ok<Entry>(h.alice.get(`/v1/transactions/${id}`)));
    expect(await now()).toEqual([]);
    await setSpread(food, true);
    expect(await now()).toEqual([groceries]);
    await setSpread(groceries, false);
    expect(await now()).toEqual([]);
    await setSpread(groceries, null);
    expect(await now()).toEqual([groceries]);
  });

  it('takes the entries already logged with it, and gives them back', async () => {
    await spend(50_000, { categoryId: shopping });
    const before = await today();
    await setSpread(shopping, true);
    expect(await today()).toMatchObject({
      spentToday: usd(0),
      spreadToday: usd(50_000),
      cycleSpent: before.cycleSpent,
    });
    await setSpread(shopping, false);
    expect(await today()).toEqual(before);
  });

  it('leaves the entries the user chose for', async () => {
    await spend(1_000, { categoryId: shopping, spread: false });
    await spend(2_000, { categoryId: food, spread: true });
    const before = await today();
    await setSpread(shopping, true);
    await setSpread(food, false);
    expect(await today()).toEqual(before);
  });

  it('does not spread gift money', async () => {
    await setSpread(shopping, true);
    const entry = await spend(1_000, {
      categoryId: shopping,
      funding: 'outside',
    });
    expect(spreadIn(entry)).toEqual([]);
    expect((await today()).spreadToday).toEqual(usd(0));
  });

  it('follows the category again once the choice is taken back', async () => {
    const entry = await spend(1_000, { categoryId: shopping, spread: true });
    const { replacement } = await ok<{ replacement: Entry }>(
      h.alice.post(`/v1/transactions/${entry.id}/edit`, {
        kind: 'expense',
        accountId: account,
        amount: usd(1_000),
        categoryId: shopping,
        spread: null,
      }),
    );
    expect(spreadIn(replacement)).toEqual([]);
    await setSpread(shopping, true);
    expect((await today()).spreadToday).toEqual(usd(1_000));
  });

  it('is only for spending', async () => {
    const response = await h.alice.patch(
      `/v1/categories/${await idOf(h.alice, 'Paycheck')}`,
      { spread: true },
    );
    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({ code: 'invalid_spread' });
  });
});

describe('a spread entry', () => {
  it('lowers the allowance and leaves today and pace alone', async () => {
    const before = await today();
    await spend(50_000, { categoryId: shopping, spread: true });
    const after = await today();
    expect(after.spentToday).toEqual(before.spentToday);
    expect(after.paceSpent).toEqual(before.paceSpent);
    expect(after.spreadToday).toEqual(usd(50_000));
    expect(after.cycleSpread).toEqual(usd(50_000));
    expect(after.cycleSpent).toEqual(usd(50_000));
    expect(after.leftToday).toEqual(after.todayAllowance);
    expect(after.todayAllowance.amountMinor).toBeLessThan(
      before.todayAllowance.amountMinor,
    );
  });

  it('is previewed as it will count', async () => {
    await setSpread(shopping, true);
    const body = {
      accountId: account,
      amount: usd(50_000),
      categoryId: shopping,
    };
    const preview = await ok<{
      allowance: { before: Money; after: Money };
      leftToday: { after: Money };
      spread: Money;
    }>(h.alice.post('/v1/budgets/cover-preview', body));
    expect(preview.spread).toEqual(usd(50_000));
    const own = await ok<{ spread: Money }>(
      h.alice.post('/v1/budgets/cover-preview', { ...body, spread: false }),
    );
    expect(own.spread).toEqual(usd(0));
    await spend(50_000, { categoryId: shopping });
    const after = await today();
    expect(after.todayAllowance).toEqual(preview.allowance.after);
    expect(after.leftToday).toEqual(preview.leftToday.after);
  });

  it('is undone and restored with its choice', async () => {
    const before = await today();
    const entry = await spend(50_000, { categoryId: shopping, spread: true });
    const spread = await today();
    await ok(h.alice.post(`/v1/transactions/${entry.id}/reverse`, {}));
    expect(await today()).toEqual(before);
    await ok(h.alice.post(`/v1/transactions/${entry.id}/restore`, {}));
    expect(await today()).toEqual(spread);
  });

  it('keeps its choice through an edit that does not say', async () => {
    const entry = await spend(5_000, {
      lines: [
        { categoryId: food, amount: usd(2_000) },
        { categoryId: shopping, amount: usd(3_000), spread: true },
      ],
    });
    expect(spreadIn(entry)).toEqual([shopping]);
    const edit = (id: string, extra: object) =>
      ok<{ replacement: Entry }>(
        h.alice.post(`/v1/transactions/${id}/edit`, {
          kind: 'expense',
          accountId: account,
          amount: usd(6_000),
          ...extra,
        }),
      );
    const kept = await edit(entry.id, { categoryId: shopping });
    expect(spreadIn(kept.replacement)).toEqual([shopping]);
    // Another category has its own say.
    const moved = await edit(kept.replacement.id, { categoryId: food });
    expect(spreadIn(moved.replacement)).toEqual([]);
    const said = await edit(moved.replacement.id, {
      categoryId: food,
      spread: true,
    });
    expect(spreadIn(said.replacement)).toEqual([food]);
  });

  it('is the user’s own share of a split bill', async () => {
    await setSpread(shopping, true);
    const { transaction } = await ok<{ transaction: Entry }>(
      h.alice.post('/v1/ious', {
        direction: 'owed-to-me',
        accountId: account,
        people: [{ person: 'Alex', amount: usd(3_000) }],
        ownShare: { amount: usd(2_000), categoryId: shopping },
      }),
    );
    expect(spreadIn(transaction)).toEqual([shopping]);
    expect(await today()).toMatchObject({
      spentToday: usd(0),
      spreadToday: usd(2_000),
    });
  });

  it('comes back from an export as recorded, with the category settings', async () => {
    // The entry and its category disagree both ways.
    await spend(4_000, { categoryId: food, spread: true });
    await setSpread(shopping, true);
    await spend(3_000, { categoryId: shopping, spread: false });
    await spend(5_000, {
      lines: [
        { categoryId: groceries, amount: usd(2_000) },
        { categoryId: shopping, amount: usd(3_000) },
      ],
    });
    const exported = await h.alice.get('/v1/export?format=json');
    await ok(h.bob.post('/v1/import?categories=replace', exported.body));
    const theirs = await today(h.bob);
    const mine = await today();
    expect(theirs.spreadToday).toEqual(usd(7_000));
    expect(theirs.spreadToday).toEqual(mine.spreadToday);
    expect(theirs.spentToday).toEqual(mine.spentToday);
    const { body } = await h.bob.get('/v1/categories');
    expect(
      (
        body as { categories: { name: string; spread: boolean | null }[] }
      ).categories.find((c) => c.name === 'Shopping')?.spread,
    ).toBe(true);
  });
});
