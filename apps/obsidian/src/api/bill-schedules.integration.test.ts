import { bundleSchema, type BillView } from '@allotr/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { TestClient, TestResponse } from './testing/http-client.ts';
import { startWithTwoUsers, type TwoUsers } from './testing/users.ts';

// Bill schedules through the API against real SQLite (docs/domain.md "Bill
// schedules"). The users joined on 1 March 2026, a Sunday, and payday is the
// 1st. Names and amounts are made up.

type Money = { amountMinor: number; currency: string };
type Today = {
  available: Money;
  billsDue: { billId: string; dueOn: string }[];
  cycleBills: { billId: string; dueOn: string }[];
};

const usd = (amountMinor: number) => ({ amountMinor, currency: 'USD' });
const started = new Date('2026-03-01T12:00:00Z');
let clock = started;
let h: TwoUsers;
let everyday = '';
let housing = '';

const at = (day: string) => {
  clock = new Date(`${day}T12:00:00Z`);
};

const code = (response: TestResponse) =>
  (response.body as { code?: string }).code;

const today = async (client: TestClient) =>
  (await client.get('/v1/today')).body as Today;

const pay = (id: string, dueOn: string) =>
  h.alice.post(`/v1/bills/${id}/payments`, {
    dueOn,
    paid: usd(5_000),
    categoryId: housing,
  });

const dues = async () =>
  (await today(h.alice)).cycleBills.map((bill) => bill.dueOn);

async function add(
  body: Record<string, unknown>,
  name = 'Cleaner',
): Promise<BillView> {
  const made = await h.alice.post('/v1/bills', {
    name,
    amount: usd(5_000),
    accountId: everyday,
    ...body,
  });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  return made.body as BillView;
}

const change = async (id: string, body: Record<string, unknown>) => {
  const changed = await h.alice.patch(`/v1/bills/${id}`, body);
  expect(changed.status, JSON.stringify(changed.body)).toBe(200);
  return changed.body as BillView;
};

const exported = async () =>
  bundleSchema.parse((await h.alice.get('/v1/export?format=json')).body);

beforeEach(async () => {
  clock = started;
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
  const list = (await h.alice.get('/v1/categories')).body as {
    categories: { id: string; name: string }[];
  };
  housing = list.categories.find((c) => c.name === 'Housing')?.id ?? '';
});

afterEach(async () => {
  await h.close();
});

const weekly = { unit: 'week', every: 1, first: '2026-03-06' };

describe('a weekly bill', () => {
  it('is reserved once for each due date in the cycle', async () => {
    const bill = await add({ schedule: weekly });
    expect(bill).toMatchObject({
      dueDay: null,
      schedule: { unit: 'week', every: 1, day: null, anchor: '2026-03-06' },
      nextDueOn: '2026-03-06',
    });
    expect(await dues()).toEqual([
      '2026-03-06',
      '2026-03-13',
      '2026-03-20',
      '2026-03-27',
    ]);
    expect((await today(h.alice)).available).toEqual(usd(380_000));
  });

  it('is paid and skipped by due date, and refuses other days', async () => {
    const { id } = await add({ schedule: weekly });
    const wrong = await h.alice.post(`/v1/bills/${id}/skips`, {
      dueOn: '2026-03-07',
    });
    expect([wrong.status, code(wrong)]).toEqual([400, 'not_a_due_date']);
    expect((wrong.body as { detail: string }).detail).toContain(
      'it is due every week on Friday',
    );
    expect((await pay(id, '2026-03-13')).status).toBe(201);
    expect(
      (await h.alice.post(`/v1/bills/${id}/skips`, { dueOn: '2026-03-06' }))
        .status,
    ).toBe(201);
    // Paying moves the reserve into spending; only the skip frees money.
    expect((await today(h.alice)).available).toEqual(usd(385_000));
    const day = await h.alice.patch(`/v1/bills/${id}`, { dueDay: 3 });
    expect([day.status, code(day)]).toEqual([400, 'not_monthly']);
  });

  it('shows every due date on the calendar, none before the first', async () => {
    await add({ schedule: weekly });
    const calendar = (
      await h.alice.get('/v1/reports/calendar?from=2026-02-20&to=2026-03-20')
    ).body as { days: { date: string; bills: unknown[] }[] };
    expect(
      calendar.days.filter((d) => d.bills.length > 0).map((d) => d.date),
    ).toEqual(['2026-03-06', '2026-03-13', '2026-03-20']);
  });
});

describe('a yearly bill', () => {
  it('is reserved only in the cycle it falls due in', async () => {
    const bill = await add({
      schedule: { unit: 'year', every: 1, first: '2026-05-12' },
    });
    expect(bill.nextDueOn).toBe('2026-05-12');
    expect((await today(h.alice)).available).toEqual(usd(400_000));
    at('2026-05-02');
    // March's cycle is still open, overdue: it has not reached the due date.
    expect(await dues()).toEqual([]);
    at('2026-05-12');
    expect(await dues()).toEqual(['2026-05-12']);
  });
});

describe('a new every-month bill', () => {
  it('needs no schedule when its first date leaves nothing out', async () => {
    const bill = await add({
      schedule: { unit: 'month', every: 1, first: '2026-03-20' },
    });
    expect(bill).toMatchObject({ dueDay: 20, nextDueOn: '2026-03-20' });
    expect((await exported()).bills[0]).toMatchObject({ dueDay: 20 });
    expect((await exported()).bills[0]?.schedule).toBeUndefined();
  });

  it('starts at the first date given', async () => {
    at('2026-03-10');
    await add({ schedule: { unit: 'month', every: 1, first: '2026-04-05' } });
    expect(await dues()).toEqual([]);
    expect((await exported()).bills[0]?.schedule).toEqual([
      { unit: 'month', every: 1, day: 5, from: '2026-04-05' },
    ]);
  });

  it('keeps the 31st through short months', async () => {
    at('2026-04-01');
    const bill = await add({
      schedule: { unit: 'month', every: 1, first: '2026-04-30', day: 31 },
    });
    expect(bill).toMatchObject({ dueDay: 31, nextDueOn: '2026-04-30' });
  });

  it('refuses a request with both or neither way of saying when', async () => {
    for (const body of [
      {},
      { dueDay: 5, schedule: weekly },
      { schedule: { ...weekly, day: 3 } },
      { schedule: { unit: 'year', every: 11, first: '2026-04-01' } },
    ]) {
      const made = await h.alice.post('/v1/bills', {
        name: 'Gym',
        amount: usd(1_000),
        accountId: everyday,
        ...body,
      });
      expect(made.status, JSON.stringify(body)).toBe(400);
    }
  });
});

describe('a changed schedule', () => {
  it('keeps the open due date and starts the next month', async () => {
    const { id } = await add({ dueDay: 5 }, 'Rent');
    at('2026-03-10');
    const preview = await h.alice.post('/v1/bills/schedule-preview', {
      billId: id,
      schedule: { unit: 'month', every: 1, first: '2026-03-25' },
    });
    expect(preview.body).toEqual({ nextDueOn: '2026-04-25' });
    const bill = await change(id, { dueDay: 25 });
    expect(bill).toMatchObject({ dueDay: 25, nextDueOn: '2026-04-25' });
    expect(await dues()).toEqual(['2026-03-05']);
    // The old day can still be paid; the new one has no March date.
    const march = await pay(id, '2026-03-25');
    expect(code(march)).toBe('not_a_due_date');
    expect((await pay(id, '2026-03-05')).status).toBe(201);
  });

  it('moves a due date still to come, and can be changed back', async () => {
    const { id } = await add({ dueDay: 5 }, 'Rent');
    at('2026-03-03');
    await change(id, { dueDay: 25 });
    expect(await dues()).toEqual(['2026-03-25']);
    await change(id, { dueDay: 5 });
    expect(await dues()).toEqual(['2026-03-05']);
    expect((await exported()).bills[0]?.schedule).toBeUndefined();
  });

  it('is not changed by saving the same schedule again', async () => {
    const { id } = await add({ schedule: weekly });
    at('2026-03-10');
    const before = (await exported()).bills[0]?.schedule;
    await change(id, {
      schedule: { unit: 'week', every: 1, first: '2026-03-13' },
    });
    expect((await exported()).bills[0]?.schedule).toEqual(before);
  });

  it('travels through export and import with its open due date', async () => {
    const { id } = await add({ dueDay: 5 }, 'Rent');
    at('2026-03-10');
    await change(id, {
      schedule: { unit: 'week', every: 2, first: '2026-03-13' },
    });
    const bundle = await exported();
    expect(bundle.bills[0]?.schedule).toEqual([
      { unit: 'month', every: 1, day: 5, until: '2026-03-10' },
      { unit: 'week', every: 2, anchor: '2026-03-13', from: '2026-03-13' },
    ]);
    const imported = await h.bob.post('/v1/import', bundle);
    expect(imported.status, JSON.stringify(imported.body)).toBe(201);
    const theirs = await today(h.bob);
    expect(theirs.billsDue.map((b) => b.dueOn)).toEqual(['2026-03-05']);
    expect(theirs.cycleBills.map((b) => b.dueOn)).toEqual([
      '2026-03-05',
      '2026-03-13',
      '2026-03-27',
    ]);
    expect(theirs.available).toEqual((await today(h.alice)).available);
  });

  it('keeps a due date paid early and its payment', async () => {
    const { id } = await add({ dueDay: 5 }, 'Rent');
    at('2026-03-03');
    await pay(id, '2026-03-05');
    const bill = await change(id, { dueDay: 25 });
    expect(bill.nextDueOn).toBe('2026-04-25');
    expect((await exported()).bills[0]?.payments).toHaveLength(1);
  });
});
