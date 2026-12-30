import { bundleSchema } from '@allotr/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { TestClient } from './testing/http-client.ts';
import { startWithTwoUsers, type TwoUsers } from './testing/users.ts';

// Refunds through the API against real SQLite and migrations (ADR 0045):
// recording, the cap, what they do to the figures, keeping them with their
// purchase through edits, splits, undo and revert, linking an income entry,
// and an export that imports back. All figures are made up.

type Money = { amountMinor: number; currency: string };
type Entry = {
  id: string;
  kind: string;
  occurredOn: string;
  note: string | null;
  categoryId: string | null;
  funding: string;
  payee: { name: string } | null;
  reversedById: string | null;
  replacedById: string | null;
  refundOf?: { purchaseId: string; canUnlink: boolean };
  postings: { amount: Money; categoryId: string | null }[];
};
type Refunds = {
  refundable: boolean;
  cost: Money | null;
  refunded: Money | null;
  remaining: Money | null;
  refunds: { id: string; amount: Money }[];
};
type Today = {
  available: Money;
  spentToday: Money;
  cycleSpent: Money;
  todayAllowance: Money;
  leftToday: Money;
};
type Summary = {
  spendingTotal: Money;
  incomeTotal: Money;
  spending: { children: { categoryId: string; amount: Money }[] }[];
};
type Problem = { code: string; detail: string };

const started = new Date('2026-04-01T12:00:00Z');
let clock = started;
let h: TwoUsers;
let everyday: string;
let savings: string;
let groceries: string;
let fun: string;
let otherIncome: string;
let paycheck: string;

const usd = (amountMinor: number): Money => ({ amountMinor, currency: 'USD' });
const day = '2026-04-10';

async function send<T>(
  path: string,
  body: unknown,
  status = 201,
  client: TestClient = h.alice,
): Promise<T> {
  const response = await client.post(path, body);
  expect(response.status, JSON.stringify(response.body)).toBe(status);
  return response.body as T;
}

async function get<T>(path: string, client: TestClient = h.alice): Promise<T> {
  const response = await client.get(path);
  expect(response.status, JSON.stringify(response.body)).toBe(200);
  return response.body as T;
}

const spend = (amount: number, extra: object = {}) =>
  send<Entry>('/v1/transactions', {
    kind: 'expense',
    accountId: everyday,
    amount: usd(amount),
    categoryId: groceries,
    occurredOn: day,
    ...extra,
  });

const earn = (amount: number, extra: object = {}) =>
  send<Entry>('/v1/transactions', {
    kind: 'income',
    accountId: everyday,
    amount: usd(amount),
    categoryId: otherIncome,
    occurredOn: day,
    ...extra,
  });

const giveBack = async (purchaseId: string, extra: object = {}) =>
  (
    await send<{ transaction: Entry }>('/v1/refunds', {
      purchaseId,
      ...extra,
    })
  ).transaction;

const refused = async (path: string, body: unknown, status: number) =>
  send<Problem>(path, body, status);

const entry = (id: string) => get<Entry>(`/v1/transactions/${id}`);
const refundsOf = (id: string) =>
  get<Refunds>(`/v1/transactions/${id}/refunds`);
const today = () => get<Today>('/v1/today');
const balance = async (id: string) =>
  (
    await get<{ accounts: { id: string; balance: Money }[] }>('/v1/accounts')
  ).accounts.find((a) => a.id === id)?.balance.amountMinor ?? 0;
const april = () =>
  get<Summary>('/v1/reports/categories?period=month&month=2026-04');
// Spending on a category itself, whether it is a group or inside one.
const spentIn = async (category: string) =>
  (await april()).spending
    .flatMap((group) => group.children)
    .find((s) => s.categoryId === category)?.amount.amountMinor ?? 0;
const reverse = (id: string) =>
  send<Entry>(`/v1/transactions/${id}/reverse`, {});

beforeAll(async () => {
  h = await startWithTwoUsers({ now: () => clock });
  await h.db
    .updateTable('users')
    .set({ created_at: started.toISOString() })
    .execute();
  const account = async (
    name: string,
    openingBalance: number,
    budgetGroup: 'on' | 'off',
  ) =>
    (
      await send<{ id: string }>('/v1/accounts', {
        name,
        currency: 'USD',
        openingBalance: usd(openingBalance),
        budgetGroup,
      })
    ).id;
  everyday = await account('Everyday', 500000, 'on');
  savings = await account('Rainy day', 100000, 'off');
  const { categories } = await get<{
    categories: { id: string; name: string }[];
  }>('/v1/categories');
  const named = (name: string) =>
    categories.find((c) => c.name === name)?.id ?? '';
  groceries = named('Groceries');
  fun = named('Fun');
  otherIncome = named('Other income');
  paycheck = named('Paycheck');
  clock = new Date(`${day}T12:00:00Z`);
});

afterAll(async () => {
  await h.close();
});

describe('recording a refund', () => {
  it('takes all that is left, today, into the account that paid', async () => {
    const before = await today();
    const spent = await spentIn(groceries);
    const purchase = await spend(4000, {
      note: 'Kettle',
      payee: 'Corner shop',
    });
    const made = await giveBack(purchase.id);

    expect(made).toMatchObject({
      kind: 'expense',
      occurredOn: day,
      categoryId: groceries,
      note: null,
      payee: { name: 'Corner shop' },
      refundOf: { purchaseId: purchase.id, canUnlink: false },
    });
    expect(await balance(everyday)).toBe(500000);
    expect(await spentIn(groceries)).toBe(spent);
    expect(await today()).toEqual(before);
    expect(await refundsOf(purchase.id)).toMatchObject({
      refundable: false,
      cost: usd(4000),
      refunded: usd(4000),
      remaining: usd(0),
      refunds: [{ id: made.id, amount: usd(4000) }],
    });
    await reverse(made.id);
    await reverse(purchase.id);
  });

  it('adds several partial refunds, never past the cost', async () => {
    const purchase = await spend(5000);
    const first = await giveBack(purchase.id, { amount: usd(2000) });
    await giveBack(purchase.id, { amount: usd(2500) });
    const over = await refused(
      '/v1/refunds',
      { purchaseId: purchase.id, amount: usd(501) },
      422,
    );
    expect(over.code).toBe('refund_too_much');
    expect(over.detail).toContain('5.00 USD');
    expect((await refundsOf(purchase.id)).remaining).toEqual(usd(500));
    // Deleting one frees it, and restoring it takes it again.
    await reverse(first.id);
    expect((await refundsOf(purchase.id)).remaining).toEqual(usd(2500));
    const taken = await giveBack(purchase.id, { amount: usd(2500) });
    const restored = await refused(
      `/v1/transactions/${first.id}/restore`,
      {},
      422,
    );
    expect(restored.code).toBe('refund_too_much');
    await reverse(taken.id);
    await send(`/v1/transactions/${first.id}/restore`, {});
    expect((await refundsOf(purchase.id)).remaining).toEqual(usd(500));
    for (const r of (await refundsOf(purchase.id)).refunds) await reverse(r.id);
    await reverse(purchase.id);
  });

  it('is not income, and cancels its part of the same day’s spending', async () => {
    const summary = await april();
    const before = await today();
    const purchase = await spend(3000);
    const made = await giveBack(purchase.id, { amount: usd(1000) });
    const after = await today();
    expect(after.spentToday.amountMinor).toBe(
      before.spentToday.amountMinor + 2000,
    );
    expect(after.todayAllowance).toEqual(before.todayAllowance);
    expect((await april()).incomeTotal).toEqual(summary.incomeTotal);
    const list = await get<{
      totals: { byCurrency: { spent: Money; income: Money }[] };
    }>(`/v1/transactions?from=${day}&to=${day}&undone=hide`);
    expect(list.totals.byCurrency[0]).toMatchObject({
      spent: usd(2000),
      income: usd(0),
    });
    const expenses = await get<{ transactions: Entry[] }>(
      `/v1/transactions?type=expense&undone=hide`,
    );
    expect(expenses.transactions.map((t) => t.id)).toContain(made.id);
    const incomes = await get<{ transactions: Entry[] }>(
      `/v1/transactions?type=income&undone=hide`,
    );
    expect(incomes.transactions.map((t) => t.id)).not.toContain(made.id);
    await reverse(made.id);
    await reverse(purchase.id);
  });

  it('of an earlier day does not move today’s spending', async () => {
    const purchase = await spend(22000, { occurredOn: '2026-04-05' });
    const before = await today();
    await giveBack(purchase.id);
    const after = await today();
    expect(after.spentToday).toEqual(before.spentToday);
    expect(after.available.amountMinor).toBe(
      before.available.amountMinor + 22000,
    );
    expect(after.todayAllowance.amountMinor).toBeGreaterThan(
      before.todayAllowance.amountMinor,
    );
    expect(after.todayAllowance.amountMinor).toBeLessThan(
      before.todayAllowance.amountMinor + 22000,
    );
  });

  it('refuses what cannot be refunded', async () => {
    const paid = await earn(1000);
    const asIncome = await refused('/v1/refunds', { purchaseId: paid.id }, 422);
    expect(asIncome.code).toBe('purchase_not_expense');
    const purchase = await spend(1000);
    const early = await refused(
      '/v1/refunds',
      { purchaseId: purchase.id, occurredOn: '2026-04-09' },
      422,
    );
    expect(early.code).toBe('refund_before_purchase');
    const yen = await send<{ id: string }>('/v1/accounts', {
      name: 'Yen wallet',
      currency: 'JPY',
      openingBalance: { amountMinor: 5000, currency: 'JPY' },
      budgetGroup: 'on',
    });
    const currency = await refused(
      '/v1/refunds',
      { purchaseId: purchase.id, accountId: yen.id },
      422,
    );
    expect(currency.code).toBe('refund_currency');
    const foreign = await spend(1000, {
      foreignAmount: { amountMinor: 900, currency: 'EUR' },
    });
    const priced = await refused(
      '/v1/refunds',
      { purchaseId: foreign.id },
      422,
    );
    expect(priced.code).toBe('purchase_foreign_currency');
    const other = await h.bob.post('/v1/refunds', { purchaseId: purchase.id });
    expect(other.status).toBe(404);
    for (const id of [paid.id, purchase.id, foreign.id]) await reverse(id);
  });

  it('repeats an idempotency key without a second entry', async () => {
    const purchase = await spend(1000);
    const headers = { 'Idempotency-Key': 'refund-once' };
    const first = await h.alice.post(
      '/v1/refunds',
      { purchaseId: purchase.id, amount: usd(400) },
      headers,
    );
    const again = await h.alice.post(
      '/v1/refunds',
      { purchaseId: purchase.id, amount: usd(400) },
      headers,
    );
    expect([first.status, again.status]).toEqual([201, 200]);
    expect(again.body).toEqual(first.body);
    expect((await refundsOf(purchase.id)).refunded).toEqual(usd(400));
    await reverse((first.body as { transaction: Entry }).transaction.id);
    await reverse(purchase.id);
  });
});

describe('a purchase with a live refund', () => {
  it('cannot be deleted, or edited below what was refunded', async () => {
    const purchase = await spend(5000);
    const made = await giveBack(purchase.id, { amount: usd(3000) });
    const deleted = await refused(
      `/v1/transactions/${purchase.id}/reverse`,
      {},
      409,
    );
    expect(deleted.code).toBe('has_refunds');
    expect(deleted.detail).toContain('Delete its refunds first');
    const smaller = await refused(
      `/v1/transactions/${purchase.id}/edit`,
      {
        kind: 'expense',
        accountId: everyday,
        amount: usd(2999),
        categoryId: groceries,
        occurredOn: day,
      },
      409,
    );
    expect(smaller.code).toBe('has_refunds');
    await refused(
      `/v1/transactions/${purchase.id}/edit`,
      {
        kind: 'transfer',
        fromAccountId: everyday,
        toAccountId: savings,
        sent: usd(5000),
        occurredOn: day,
      },
      409,
    );
    // Nothing moved.
    expect((await entry(purchase.id)).reversedById).toBeNull();
    await reverse(made.id);
    await reverse(purchase.id);
  });

  it('takes its refunds along through an edit and a revert', async () => {
    const funBefore = await spentIn(fun);
    const groceriesBefore = await spentIn(groceries);
    const purchase = await spend(5000);
    await giveBack(purchase.id, { amount: usd(3000) });
    const edited = await send<{ replacement: Entry }>(
      `/v1/transactions/${purchase.id}/edit`,
      {
        kind: 'expense',
        accountId: everyday,
        amount: usd(4000),
        categoryId: fun,
        occurredOn: day,
        payee: 'Game shop',
      },
    );
    const carried = await refundsOf(edited.replacement.id);
    expect(carried.refunded).toEqual(usd(3000));
    expect(await spentIn(fun)).toBe(funBefore + 1000);
    expect(await spentIn(groceries)).toBe(groceriesBefore);
    const moved = await entry(carried.refunds[0]?.id ?? '');
    expect(moved).toMatchObject({
      categoryId: fun,
      payee: { name: 'Game shop' },
      refundOf: { purchaseId: edited.replacement.id },
    });

    const back = await send<{ replacement: Entry }>(
      `/v1/transactions/${purchase.id}/revert`,
      {},
    );
    const after = await refundsOf(back.replacement.id);
    expect(after.refunded).toEqual(usd(3000));
    expect(await spentIn(groceries)).toBe(groceriesBefore + 2000);
    expect(await spentIn(fun)).toBe(funBefore);
    await reverse(after.refunds[0]?.id ?? '');
    await reverse(back.replacement.id);
  });

  it('keeps an undone refund for its restore', async () => {
    const purchase = await spend(5000);
    const made = await giveBack(purchase.id, { amount: usd(3000) });
    await reverse(made.id);
    const edited = await send<{ replacement: Entry }>(
      `/v1/transactions/${purchase.id}/edit`,
      {
        kind: 'expense',
        accountId: everyday,
        amount: usd(5000),
        categoryId: fun,
        occurredOn: day,
      },
    );
    await send(`/v1/transactions/${made.id}/restore`, {});
    const state = await refundsOf(edited.replacement.id);
    expect(state.refunded).toEqual(usd(3000));
    expect((await entry(state.refunds[0]?.id ?? '')).categoryId).toBe(fun);
    await reverse(state.refunds[0]?.id ?? '');
    await reverse(edited.replacement.id);
    const gone = await refused(`/v1/transactions/${made.id}/restore`, {}, 409);
    expect(gone.code).toBeDefined();
  });

  it('shares a split purchase in proportion, or by the lines given', async () => {
    const purchase = await send<Entry>('/v1/transactions', {
      kind: 'expense',
      accountId: everyday,
      amount: usd(1000),
      lines: [
        { categoryId: groceries, amount: usd(700) },
        { categoryId: fun, amount: usd(300) },
      ],
      occurredOn: day,
    });
    const first = await giveBack(purchase.id, { amount: usd(333) });
    expect(
      first.postings.filter((p) => p.categoryId).map((p) => p.amount),
    ).toEqual([usd(-233), usd(-100)]);
    const wrong = await refused(
      '/v1/refunds',
      {
        purchaseId: purchase.id,
        amount: usd(300),
        lines: [{ categoryId: fun, amount: usd(300) }],
      },
      422,
    );
    expect(wrong.code).toBe('refund_lines');
    const second = await giveBack(purchase.id, {
      amount: usd(200),
      lines: [{ categoryId: fun, amount: usd(200) }],
    });
    expect(second.categoryId).toBe(fun);
    await reverse(first.id);
    await reverse(second.id);
    await reverse(purchase.id);
  });

  it('can only be refunded by the user’s own share of a shared bill', async () => {
    const purchase = await spend(3000);
    const made = await giveBack(purchase.id, { amount: usd(500) });
    const tooMuch = await refused(
      `/v1/ious/from/${purchase.id}`,
      { people: [{ person: 'Sam', amount: usd(2600) }] },
      409,
    );
    expect(tooMuch.code).toBe('has_refunds');
    const split = await send<{ transaction: Entry }>(
      `/v1/ious/from/${purchase.id}`,
      { people: [{ person: 'Sam', amount: usd(2000) }] },
    );
    expect(await refundsOf(split.transaction.id)).toMatchObject({
      cost: usd(1000),
      refunded: usd(500),
      remaining: usd(500),
    });
    const over = await refused(
      '/v1/refunds',
      { purchaseId: split.transaction.id, amount: usd(501) },
      422,
    );
    expect(over.code).toBe('refund_too_much');
    await reverse(
      (await refundsOf(split.transaction.id)).refunds[0]?.id ?? made.id,
    );
  });
});

describe('editing a refund', () => {
  it('replaces it, within the cap, and the plain edit refuses', async () => {
    const purchase = await spend(5000);
    const made = await giveBack(purchase.id, { amount: usd(1000) });
    const plain = await refused(
      `/v1/transactions/${made.id}/edit`,
      {
        kind: 'expense',
        accountId: everyday,
        amount: usd(1000),
        categoryId: groceries,
        occurredOn: day,
      },
      409,
    );
    expect(plain.code).toBe('is_refund');
    const edited = await send<{ transaction: Entry }>(
      `/v1/refunds/${made.id}/edit`,
      { amount: usd(4000), accountId: savings, note: 'Store credit' },
    );
    expect(edited.transaction).toMatchObject({
      note: 'Store credit',
      refundOf: { purchaseId: purchase.id },
    });
    expect((await refundsOf(purchase.id)).refunded).toEqual(usd(4000));
    expect((await entry(made.id)).replacedById).toBe(edited.transaction.id);
    await refused(
      `/v1/refunds/${edited.transaction.id}/edit`,
      { amount: usd(5001) },
      422,
    );
    await reverse(edited.transaction.id);
    await reverse(purchase.id);
  });
});

describe('linking an income entry', () => {
  it('turns it into the refund and back, without moving balances', async () => {
    const purchase = await spend(8000, { note: 'Shoes' });
    const money = await earn(3000, { note: 'Return', payee: 'Shoe shop' });
    const held = await balance(everyday);
    const summary = await april();
    const { candidates } = await get<{
      candidates: { transaction: Entry; remaining: Money }[];
    }>(`/v1/transactions/${money.id}/refund-candidates`);
    expect(candidates.map((c) => c.transaction.id)).toContain(purchase.id);
    const linked = await send<{ transaction: Entry }>('/v1/refunds/link', {
      purchaseId: purchase.id,
      incomeId: money.id,
    });
    expect(linked.transaction).toMatchObject({
      note: 'Return',
      categoryId: groceries,
      payee: null,
      refundOf: { purchaseId: purchase.id, canUnlink: true },
    });
    expect(await balance(everyday)).toBe(held);
    expect((await april()).incomeTotal.amountMinor).toBe(
      summary.incomeTotal.amountMinor - 3000,
    );
    const unlinked = await send<{ transaction: Entry }>(
      `/v1/refunds/${linked.transaction.id}/unlink`,
      {},
    );
    expect(unlinked.transaction).toMatchObject({
      kind: 'income',
      categoryId: otherIncome,
      note: 'Return',
      payee: { name: 'Shoe shop' },
    });
    expect((await april()).incomeTotal).toEqual(summary.incomeTotal);
    expect((await refundsOf(purchase.id)).refunded).toEqual(usd(0));
    await reverse(unlinked.transaction.id);
    await reverse(purchase.id);
  });

  it('refuses a paycheck, and more than is left', async () => {
    const purchase = await spend(1000);
    const pay = await earn(500, { categoryId: paycheck });
    const big = await earn(1001);
    const first = await refused(
      '/v1/refunds/link',
      { purchaseId: purchase.id, incomeId: pay.id },
      422,
    );
    expect(first.code).toBe('refund_not_linkable');
    const second = await refused(
      '/v1/refunds/link',
      { purchaseId: purchase.id, incomeId: big.id },
      422,
    );
    expect(second.code).toBe('refund_too_much');
    for (const id of [purchase.id, pay.id, big.id]) await reverse(id);
  });
});

describe('exports', () => {
  it('writes refunds that import back the same', async () => {
    const purchase = await spend(6000, { note: 'Lamp', payee: 'Corner shop' });
    await giveBack(purchase.id, { amount: usd(1500), note: 'Scratched' });
    const money = await earn(1000, { note: 'Cashback', payee: 'Corner shop' });
    await send('/v1/refunds/link', {
      purchaseId: purchase.id,
      incomeId: money.id,
    });
    const bundle = bundleSchema.parse(await get('/v1/export?format=json'));
    const refunds = bundle.transactions.filter((t) => t.kind === 'refund');
    expect(refunds.length).toBeGreaterThanOrEqual(2);
    expect(refunds.some((r) => r.wasIncome !== undefined)).toBe(true);

    const csv = await h.alice.get('/v1/export?format=csv');
    expect(csv.body).toContain(',refund,');
    const beancount = await h.alice.get('/v1/export?format=beancount');
    expect(beancount.body).toContain('Scratched');

    const fresh = await startWithTwoUsers({ now: () => clock });
    try {
      const imported = await fresh.alice.post('/v1/import', bundle);
      expect(imported.status, JSON.stringify(imported.body)).toBe(201);
      const again = bundleSchema.parse(
        (await fresh.alice.get('/v1/export?format=json')).body,
      );
      const strip = (b: typeof bundle) =>
        JSON.stringify(b.transactions).replace(
          /"(ref|purchase|withdrawal|expense|iou)":"[^"]*",?/g,
          '',
        );
      expect(strip(again)).toBe(strip(bundle));
      const summary = await get<Summary>(
        '/v1/reports/categories?period=month&month=2026-04',
        fresh.alice,
      );
      expect(summary.spendingTotal).toEqual((await april()).spendingTotal);
    } finally {
      await fresh.close();
    }
  });
});
