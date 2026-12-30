import { bundleSchema } from '@allotr/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { TestClient, TestResponse } from './testing/http-client.ts';
import { startWithTwoUsers, type TwoUsers } from './testing/users.ts';

// Unpaid due dates carried into later cycles, and skipping them, through the
// API against real SQLite. The users joined on 1 March 2026 (UTC) and payday
// is the 1st. Names and amounts are made up.

type Money = { amountMinor: number; currency: string };
type Today = {
  available: Money;
  billsDue: { billId: string; dueOn: string }[];
  cycleBills: {
    dueOn: string;
    paidOn: string | null;
    skippedOn: string | null;
  }[];
};

const usd = (amountMinor: number) => ({ amountMinor, currency: 'USD' });
const started = new Date('2026-03-01T12:00:00Z');
let clock = started;
let h: TwoUsers;
let everyday = '';
let rent = '';

const at = (day: string) => {
  clock = new Date(`${day}T12:00:00Z`);
};

const code = (response: TestResponse) =>
  (response.body as { code?: string }).code;

const today = async (client: TestClient) =>
  (await client.get('/v1/today')).body as Today;

const skip = (dueOn: string) =>
  h.alice.post(`/v1/bills/${rent}/skips`, { dueOn });

const pay = (dueOn: string) =>
  h.alice.post(`/v1/bills/${rent}/payments`, {
    dueOn,
    paid: usd(80_000),
  });

const due = async () =>
  (await today(h.alice)).billsDue.map((bill) => bill.dueOn);

beforeAll(async () => {
  h = await startWithTwoUsers({ now: () => clock });
  await h.db
    .updateTable('users')
    .set({ created_at: started.toISOString() })
    .execute();
  const account = await h.alice.post('/v1/accounts', {
    name: 'Everyday',
    currency: 'USD',
    openingBalance: usd(400_000),
  });
  everyday = (account.body as { id: string }).id;
  const categories = (await h.alice.get('/v1/categories')).body as {
    categories: { id: string; name: string }[];
  };
  const made = await h.alice.post('/v1/bills', {
    name: 'Rent',
    amount: usd(80_000),
    accountId: everyday,
    categoryId: categories.categories.find((c) => c.name === 'Housing')?.id,
    dueDay: 30,
  });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  rent = (made.body as { id: string }).id;
  // A paycheck opens April with March's rent still open.
  at('2026-04-01');
  const paycheck = await h.alice.post('/v1/transactions', {
    kind: 'income',
    accountId: everyday,
    amount: usd(10_000),
    categoryId: categories.categories.find((c) => c.name === 'Paycheck')?.id,
  });
  expect(paycheck.status, JSON.stringify(paycheck.body)).toBe(201);
});

afterAll(async () => {
  await h.close();
});

describe('a due date left unpaid', () => {
  it('stays reserved and due in the next cycle', async () => {
    expect(await today(h.alice)).toMatchObject({
      available: usd(250_000),
      billsDue: [{ billId: rent, dueOn: '2026-03-30' }],
      cycleBills: [{ dueOn: '2026-03-30' }, { dueOn: '2026-04-30' }],
    });
  });

  it('comes back after an export and import', async () => {
    const exported = (await h.alice.get('/v1/export?format=json')).body;
    // The paycheck is later than the bill's first day, with rent open between.
    expect(bundleSchema.parse(exported).bills[0]?.carryFrom).toBe('2026-03-01');
    const imported = await h.bob.post('/v1/import', exported);
    expect(imported.status, JSON.stringify(imported.body)).toBe(201);
    expect((await today(h.bob)).billsDue.map((bill) => bill.dueOn)).toEqual([
      '2026-03-30',
    ]);
    expect((await today(h.bob)).available).toEqual(usd(250_000));
  });

  it('is released by a skip, which can be taken back', async () => {
    const skipped = await skip('2026-03-30');
    expect(skipped.status, JSON.stringify(skipped.body)).toBe(201);
    expect(skipped.body).toMatchObject({
      payments: [],
      skips: [{ dueOn: '2026-03-30', skippedOn: '2026-04-01' }],
    });
    expect(await today(h.alice)).toMatchObject({
      available: usd(330_000),
      billsDue: [],
      cycleBills: [
        { dueOn: '2026-03-30', paidOn: null, skippedOn: '2026-04-01' },
        { dueOn: '2026-04-30' },
      ],
    });

    const again = await skip('2026-03-30');
    expect([again.status, code(again)]).toEqual([409, 'bill_already_skipped']);
    const paid = await pay('2026-03-30');
    expect([paid.status, code(paid)]).toEqual([409, 'bill_skipped']);
    const exported = bundleSchema.parse(
      (await h.alice.get('/v1/export?format=json')).body,
    );
    expect(exported.bills[0]?.skips).toEqual([
      { dueOn: '2026-03-30', skippedOn: '2026-04-01' },
    ]);
    // Nothing is left open, so the latest entry's day says the same.
    expect(exported.bills[0]?.carryFrom).toBeUndefined();

    const back = await h.alice.delete(`/v1/bills/${rent}/skips/2026-03-30`);
    expect(back.status).toBe(200);
    expect(await due()).toEqual(['2026-03-30']);
    const twice = await h.alice.delete(`/v1/bills/${rent}/skips/2026-03-30`);
    expect([twice.status, code(twice)]).toEqual([404, 'skip_not_found']);
  });

  it('refuses to skip a paid due date or a day that is not one', async () => {
    const wrong = await skip('2026-03-29');
    expect([wrong.status, code(wrong)]).toEqual([400, 'not_a_due_date']);
    expect((await pay('2026-03-30')).status).toBe(201);
    const paid = await skip('2026-03-30');
    expect([paid.status, code(paid)]).toEqual([409, 'bill_already_paid']);
    expect(await due()).toEqual([]);
    expect(
      (await h.alice.delete(`/v1/bills/${rent}/payments/2026-03-30`)).status,
    ).toBe(200);
    expect(await due()).toEqual(['2026-03-30']);
  });

  it('is not brought back by resuming a paused bill', async () => {
    const patch = (body: Record<string, unknown>) =>
      h.alice.patch(`/v1/bills/${rent}`, body);
    // Saying it is active, as it already is, changes nothing.
    await patch({ active: true });
    expect(await due()).toEqual(['2026-03-30']);
    await patch({ active: false });
    at('2026-06-10');
    await patch({ active: true });
    // The open cycle's own due dates count as they always did.
    expect(await due()).toEqual(['2026-04-30', '2026-05-30']);
    // The next cycle carries over none of them.
    const list = (await h.alice.get('/v1/categories')).body as {
      categories: { id: string; name: string }[];
    };
    await h.alice.post('/v1/transactions', {
      kind: 'income',
      accountId: everyday,
      amount: usd(10_000),
      categoryId: list.categories.find((c) => c.name === 'Paycheck')?.id,
    });
    expect(await due()).toEqual([]);
  });

  it('keeps what is already open when the due day moves', async () => {
    at('2026-07-05');
    expect(await due()).toEqual(['2026-06-30']);
    await h.alice.patch(`/v1/bills/${rent}`, { dueDay: 2 });
    // June's stays to pay. July's day under the new schedule has passed.
    expect(await due()).toEqual(['2026-06-30']);
    const bill = (await h.alice.get(`/v1/bills/${rent}`)).body;
    expect(bill).toMatchObject({ dueDay: 2, nextDueOn: '2026-08-02' });
    expect((await pay('2026-06-30')).status).toBe(201);
    at('2026-08-02');
    expect(await due()).toEqual(['2026-08-02']);
  });
});
