import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  billSchema,
  bundleSchema,
  localDateSchema,
  todaySchema,
  transactionSchema,
} from '@allotr/shared';
import { payBill } from '@allotr/store';
import type { TestClient, TestResponse } from './testing/http-client.ts';
import { startWithTwoUsers, userIdOf, type TwoUsers } from './testing/users.ts';

// Paying a due date in parts, and one entry paying several (docs/domain.md
// "Bill parts", ADR 0051). The clock is fixed at 15 March 2026 (UTC); from
// 5,000.00 on budget a 1,380.00 rent is due on the 20th and a 64.00
// electricity bill on the 25th. Made-up figures.

const started = new Date('2026-03-15T12:00:00Z');
const eur = (amountMinor: number) => ({ amountMinor, currency: 'EUR' });
const rentDue = '2026-03-20';
const powerDue = '2026-03-25';
/** Available with both bills reserved and nothing paid. */
const START = 500_000 - 138_000 - 6_400;

let h: TwoUsers;
let everyday: string;
let housing: string;
let utilities: string;
let rent: string;
let power: string;

const code = (response: TestResponse) =>
  (response.body as { code?: string }).code;

async function ok(response: Promise<TestResponse>): Promise<TestResponse> {
  const got = await response;
  expect(got.status, JSON.stringify(got.body)).toBeLessThan(300);
  return got;
}

async function today(client: TestClient = h.alice) {
  return todaySchema.parse((await ok(client.get('/v1/today'))).body);
}

const available = async (client?: TestClient) =>
  (await today(client)).available.amountMinor;

async function bill(id = rent) {
  return billSchema.parse((await ok(h.alice.get(`/v1/bills/${id}`))).body);
}

/** What is still reserved for each of the cycle's due dates. */
async function open() {
  return (await today()).cycleBills
    .filter((b) => b.paidOn === null && b.skippedOn === null)
    .map((b) => [b.dueOn, b.amount.amountMinor]);
}

async function entry(id: string) {
  return transactionSchema.parse(
    (await ok(h.alice.get(`/v1/transactions/${id}`))).body,
  );
}

const pay = (
  id: string,
  dueOn: string,
  minor: number,
  more: Record<string, unknown> = {},
) =>
  h.alice.post(`/v1/bills/${id}/payments`, {
    dueOn,
    paid: eur(minor),
    ...more,
  });

const line = (
  billId: string,
  dueOn: string,
  minor: number,
  more: Record<string, unknown> = {},
) => ({ billId, dueOn, amount: eur(minor), ...more });

async function payBoth(rentMinor = 138_000, powerMinor = 5_800) {
  const done = await ok(
    h.alice.post('/v1/bill-payments', {
      lines: [
        line(rent, rentDue, rentMinor),
        line(power, powerDue, powerMinor),
      ],
    }),
  );
  return (done.body as { transactionId: string }).transactionId;
}

async function log(minor: number, over: Record<string, unknown> = {}) {
  const made = await ok(
    h.alice.post('/v1/transactions', {
      kind: 'expense',
      accountId: everyday,
      amount: eur(minor),
      categoryId: housing,
      ...over,
    }),
  );
  return (made.body as { id: string }).id;
}

async function edit(id: string, over: Record<string, unknown>) {
  const done = await ok(
    h.alice.post(`/v1/transactions/${id}/edit`, {
      kind: 'expense',
      accountId: everyday,
      categoryId: housing,
      ...over,
    }),
  );
  return done.body as {
    replacement: { id: string };
    notices: { code: string; billId: string; message: string }[];
  };
}

/** The entry of the part of this amount. */
const entryOfPart = async (minor: number) =>
  (await bill()).payments.find((p) => p.amount?.amountMinor === minor)
    ?.transactionId ?? '';

beforeEach(async () => {
  h = await startWithTwoUsers({ now: () => started });
  for (const client of [h.alice, h.bob]) {
    await ok(
      client.patch('/v1/settings/ledger', {
        defaultCurrency: 'EUR',
        paydayRule: 'manual',
        paydayOverride: '2026-04-10',
      }),
    );
  }
  const made = await ok(
    h.alice.post('/v1/accounts', {
      name: 'Everyday',
      currency: 'EUR',
      openingBalance: eur(500_000),
    }),
  );
  everyday = (made.body as { id: string }).id;
  const categories = (
    (await ok(h.alice.get('/v1/categories'))).body as {
      categories: { id: string; name: string }[];
    }
  ).categories;
  const category = (name: string) =>
    categories.find((c) => c.name === name)?.id ?? '';
  housing = category('Bills and subscriptions');
  utilities = category('Food');
  const add = async (
    name: string,
    minor: number,
    dueDay: number,
    categoryId: string,
  ) =>
    (
      (
        await ok(
          h.alice.post('/v1/bills', {
            name,
            amount: eur(minor),
            accountId: everyday,
            categoryId,
            dueDay,
          }),
        )
      ).body as { id: string }
    ).id;
  rent = await add('Rent', 138_000, 20, housing);
  power = await add('Electricity', 6_400, 25, utilities);
});

afterEach(() => h.close());

describe('paying a due date in parts', () => {
  it.each([
    ['a part', true],
    ['the rest', false],
  ])('refuses %s with neither an amount nor an entry', async (_, part) => {
    if (!part) await ok(pay(rent, rentDue, 70_000, { part: true }));
    const before = { bill: await bill(), today: await today() };
    const body = { dueOn: rentDue, ...(part ? { part } : {}) };
    const response = await h.alice.post(`/v1/bills/${rent}/payments`, body);
    expect(response.status).toBe(400);
    expect(JSON.stringify(response.body)).toContain(
      'Give either paid or transactionId',
    );
    // The store says the same to a caller that does not come through HTTP.
    await expect(
      payBill(
        h.db,
        await userIdOf(h.alice),
        rent,
        { ...body, dueOn: localDateSchema.parse(rentDue) },
        started,
      ),
    ).rejects.toThrow('Give the amount paid, or link the entry that paid it.');
    expect({ bill: await bill(), today: await today() }).toEqual(before);
  });

  it('keeps the rest reserved, due and matched', async () => {
    expect(await available()).toBe(START);
    await ok(pay(rent, rentDue, 70_000, { part: true }));
    expect(await available()).toBe(START);
    expect(await open()).toEqual([
      [rentDue, 68_000],
      [powerDue, 6_400],
    ]);
    expect((await today()).cycleBills[0]?.partPaid).toEqual(eur(70_000));
    expect(await bill()).toMatchObject({
      nextDueOn: rentDue,
      reserve: eur(68_000),
      payments: [{ amount: eur(70_000), paid: eur(70_000) }],
    });
    // What is left is matched by an entry of it.
    const rest = await log(68_000, { note: 'Rent' });
    const matches = (await ok(h.alice.get('/v1/bills/matches'))).body;
    expect(matches).toMatchObject({
      matches: [{ billId: rent, dueOn: rentDue, entry: { id: rest } }],
    });
    await ok(
      h.alice.post(`/v1/bills/${rent}/payments`, {
        dueOn: rentDue,
        transactionId: rest,
      }),
    );
    expect(await available()).toBe(START);
    expect(await open()).toEqual([[powerDue, 6_400]]);
    expect((await bill()).nextDueOn).toBe('2026-04-20');
    expect((await entry(rest)).billShares).toMatchObject([
      { billId: rent, dueOn: rentDue, amount: eur(68_000) },
    ]);
  });

  it('settles with a smaller amount unless it is a part', async () => {
    await ok(pay(power, powerDue, 5_800));
    expect(await available()).toBe(START + 600);
    expect(await open()).toEqual([[rentDue, 138_000]]);
    // A whole mark, as before parts.
    expect((await bill(power)).payments[0]).not.toHaveProperty('amount');
  });

  it('settles when the parts reach the amount, or pass it', async () => {
    await ok(pay(rent, rentDue, 70_000, { part: true }));
    await ok(pay(rent, rentDue, 80_000, { part: true }));
    expect(await open()).toEqual([[powerDue, 6_400]]);
    expect(await available()).toBe(START - 12_000);
    expect(code(await pay(rent, rentDue, 100))).toBe('bill_already_paid');
  });

  it('reopens just the part that is undone, also after a new amount', async () => {
    await ok(pay(rent, rentDue, 70_000, { part: true }));
    const first = await entryOfPart(70_000);
    await ok(pay(rent, rentDue, 68_000, { part: true }));
    // A dearer rent does not open a settled due date again.
    await ok(h.alice.patch(`/v1/bills/${rent}`, { amount: eur(150_000) }));
    expect(await open()).toEqual([[powerDue, 6_400]]);
    await ok(h.alice.post(`/v1/transactions/${first}/reverse`, {}));
    expect(await open()).toEqual([
      [rentDue, 70_000],
      [powerDue, 6_400],
    ]);
    expect(await available()).toBe(START);
    await ok(h.alice.post(`/v1/transactions/${first}/restore`));
    expect(await open()).toEqual([[powerDue, 6_400]]);
  });

  it('can be settled as it stands, and undone one part at a time', async () => {
    const settle = () =>
      h.alice.post(`/v1/bills/${rent}/payments/${rentDue}/settle`);
    expect(code(await settle())).toBe('bill_not_part_paid');
    await ok(pay(rent, rentDue, 70_000, { part: true }));
    const first = await entryOfPart(70_000);
    await ok(pay(rent, rentDue, 30_000, { part: true }));
    const second = await entryOfPart(30_000);
    expect(
      code(await h.alice.post(`/v1/bills/${rent}/skips`, { dueOn: rentDue })),
    ).toBe('bill_part_paid');
    await ok(settle());
    expect(await open()).toEqual([[powerDue, 6_400]]);
    expect(await available()).toBe(START + 38_000);
    expect(code(await settle())).toBe('bill_already_paid');

    await ok(
      h.alice.delete(
        `/v1/bills/${rent}/payments/${rentDue}?transactionId=${second}`,
      ),
    );
    expect(await open()).toEqual([
      [rentDue, 30_000],
      [powerDue, 6_400],
    ]);
    expect((await bill()).payments.map((p) => p.transactionId)).toEqual([
      first,
    ]);
    // Recorded with the mark, so undone with it.
    expect((await entry(second)).reversedById).not.toBeNull();
    // Without an entry named, every part goes.
    await ok(h.alice.delete(`/v1/bills/${rent}/payments/${rentDue}`));
    expect(await available()).toBe(START);
    expect((await bill()).payments).toEqual([]);
  });

  it('follows an edit of a part', async () => {
    await ok(pay(rent, rentDue, 70_000, { part: true }));
    const paid = await entryOfPart(70_000);
    const { replacement, notices } = await edit(paid, {
      amount: eur(100_000),
    });
    expect(notices).toEqual([]);
    expect((await bill()).payments).toMatchObject([
      { transactionId: replacement.id, amount: eur(100_000) },
    ]);
    expect(await open()).toEqual([
      [rentDue, 38_000],
      [powerDue, 6_400],
    ]);
    expect(await available()).toBe(START);
  });

  it('keeps a due date settled by one entry settled through an edit', async () => {
    await ok(pay(rent, rentDue, 70_000, { part: true }));
    await ok(h.alice.post(`/v1/bills/${rent}/payments/${rentDue}/settle`));
    await edit(await entryOfPart(70_000), { amount: eur(72_000) });
    expect(await open()).toEqual([[powerDue, 6_400]]);
    expect(await available()).toBe(START + 66_000);
  });

  it('keeps a part-paid due date through a schedule change', async () => {
    await ok(pay(rent, rentDue, 70_000, { part: true }));
    await ok(h.alice.patch(`/v1/bills/${rent}`, { dueDay: 28 }));
    expect(await open()).toEqual([
      [rentDue, 68_000],
      [powerDue, 6_400],
    ]);
  });

  it('links a logged entry as a part', async () => {
    const paid = await log(30_000);
    await ok(
      h.alice.post(`/v1/bills/${rent}/payments`, {
        dueOn: rentDue,
        transactionId: paid,
        part: true,
      }),
    );
    expect(await available()).toBe(START);
    expect(await open()).toEqual([
      [rentDue, 108_000],
      [powerDue, 6_400],
    ]);
    expect((await entry(paid)).billShares).toMatchObject([
      { billId: rent, amount: eur(30_000) },
    ]);
  });

  it('refuses to change the currency while a part is paid', async () => {
    await ok(pay(rent, rentDue, 70_000, { part: true }));
    const dollars = await ok(
      h.alice.post('/v1/accounts', {
        name: 'Dollars',
        currency: 'USD',
        openingBalance: { amountMinor: 0, currency: 'USD' },
      }),
    );
    const changed = await h.alice.patch(`/v1/bills/${rent}`, {
      accountId: (dollars.body as { id: string }).id,
      amount: { amountMinor: 150_000, currency: 'USD' },
    });
    expect(code(changed)).toBe('bill_part_paid');
  });
});

describe('one entry that pays several bills', () => {
  it('records a line per category and settles both', async () => {
    const paid = await payBoth();
    const got = await entry(paid);
    expect(got.note).toBe('Rent, Electricity');
    expect(
      got.postings
        .filter((p) => p.categoryId !== null)
        .map((p) => [p.categoryId, p.amount.amountMinor])
        .sort(),
    ).toEqual(
      [
        [housing, 138_000],
        [utilities, 5_800],
      ].sort(),
    );
    expect(got.billShares).toMatchObject([
      { billName: 'Rent', amount: eur(138_000) },
      { billName: 'Electricity', amount: eur(5_800) },
    ]);
    expect(await open()).toEqual([]);
    expect(await available()).toBe(START + 600);
    const now = await today();
    expect(now.allocation.paidBills).toEqual(eur(143_800));
    expect(now.paceSpent).toEqual(eur(0));
    expect((await ok(h.alice.get('/v1/payday-plan'))).body).toMatchObject({
      bills: eur(143_800),
    });
  });

  it('links an entry only when the amounts add up to it', async () => {
    const paid = await log(143_800);
    const combine = (powerMinor: number) =>
      h.alice.post('/v1/bill-payments', {
        transactionId: paid,
        lines: [
          line(rent, rentDue, 138_000),
          line(power, powerDue, powerMinor),
        ],
      });
    const wrong = await combine(6_400);
    expect(wrong.status).toBe(400);
    expect(code(wrong)).toBe('amounts_do_not_match');
    expect((wrong.body as { detail: string }).detail).toContain('add up');
    await ok(combine(5_800));
    // Linking keeps the entry's own category.
    expect((await entry(paid)).categoryId).toBe(housing);
    expect(await available()).toBe(START + 600);
    expect(code(await combine(5_800))).toBe('bill_already_paid');
  });

  it('refuses bills of different accounts, and the same due date twice', async () => {
    const other = (
      (
        await ok(
          h.alice.post('/v1/accounts', {
            name: 'Other',
            currency: 'EUR',
            openingBalance: eur(0),
          }),
        )
      ).body as { id: string }
    ).id;
    await ok(h.alice.patch(`/v1/bills/${power}`, { accountId: other }));
    const post = (lines: unknown[]) =>
      h.alice.post('/v1/bill-payments', { lines });
    expect(
      code(await post([line(rent, rentDue, 100), line(power, powerDue, 100)])),
    ).toBe('bills_different_accounts');
    expect(
      code(await post([line(rent, rentDue, 100), line(rent, rentDue, 100)])),
    ).toBe('invalid_request');
  });

  it('keeps another user out', async () => {
    const response = await h.bob.post('/v1/bill-payments', {
      lines: [line(rent, rentDue, 100), line(power, powerDue, 100)],
    });
    expect(response.status).toBe(404);
  });

  it('opens both when one line is undone', async () => {
    const paid = await payBoth();
    await ok(h.alice.delete(`/v1/bills/${power}/payments/${powerDue}`));
    expect(await available()).toBe(START);
    expect((await entry(paid)).reversedById).not.toBeNull();
    expect((await bill()).payments).toEqual([]);
  });

  it('keeps a linked entry when unlinked', async () => {
    const paid = await log(144_400, { note: 'Rent' });
    await ok(
      h.alice.post('/v1/bill-payments', {
        transactionId: paid,
        lines: [line(rent, rentDue, 138_000), line(power, powerDue, 6_400)],
      }),
    );
    await ok(h.alice.delete(`/v1/bills/${rent}/payments/${rentDue}`));
    expect((await entry(paid)).reversedById).toBeNull();
    expect((await entry(paid)).billId).toBeNull();
    expect((await bill(power)).payments).toEqual([]);
  });

  it('opens both when deleted, and pays both again when restored', async () => {
    const paid = await payBoth();
    await ok(h.alice.post(`/v1/transactions/${paid}/reverse`, {}));
    expect(await available()).toBe(START);
    await ok(h.alice.post(`/v1/transactions/${paid}/restore`));
    expect(await open()).toEqual([]);
    expect(await available()).toBe(START + 600);
  });

  it('opens both when an edit changes the total, and reverts', async () => {
    const paid = await payBoth();
    const { notices } = await edit(paid, { amount: eur(150_000) });
    expect(notices.map((n) => n.code)).toEqual([
      'bill_payment_unlinked',
      'bill_payment_unlinked',
    ]);
    expect(notices[0]?.message).toContain('no longer matches');
    expect(await available()).toBe(500_000 - 150_000 - 144_400);
    await ok(h.alice.post(`/v1/transactions/${paid}/revert`));
    expect(await open()).toEqual([]);
    expect(await available()).toBe(START + 600);
  });

  it('keeps the marks through a split that leaves the total', async () => {
    const paid = await payBoth();
    const done = await ok(
      h.alice.post(`/v1/transactions/${paid}/edit`, {
        kind: 'expense',
        accountId: everyday,
        amount: eur(143_800),
        lines: [
          { categoryId: housing, amount: eur(100_000) },
          { categoryId: utilities, amount: eur(43_800) },
        ],
      }),
    );
    expect(done.body).toMatchObject({ notices: [] });
    expect(await open()).toEqual([]);
  });

  it('counts the whole entry as bills after one bill is deleted', async () => {
    await payBoth();
    await ok(h.alice.delete(`/v1/bills/${power}`));
    const now = await today();
    expect(now.allocation.paidBills).toEqual(eur(143_800));
    expect((await ok(h.alice.get('/v1/payday-plan'))).body).toMatchObject({
      bills: eur(143_800),
    });
  });
});

describe('the bundle', () => {
  const exported = async (client: TestClient) =>
    bundleSchema.parse((await ok(client.get('/v1/export?format=json'))).body);

  it('names no amounts for whole payments', async () => {
    await ok(pay(rent, rentDue, 138_000));
    const [first] = (await exported(h.alice)).bills.flatMap((b) => b.payments);
    expect(Object.keys(first ?? {}).sort()).toEqual([
      'dueOn',
      'paidOn',
      'recorded',
      'transaction',
    ]);
  });

  it('carries parts and combined entries to the same figures', async () => {
    await ok(pay(rent, rentDue, 70_000, { part: true }));
    await ok(
      h.alice.post('/v1/bill-payments', {
        lines: [
          line(rent, rentDue, 20_000, { part: true }),
          line(power, powerDue, 5_800),
        ],
      }),
    );
    const bundle = await exported(h.alice);
    await ok(h.bob.post('/v1/import', bundle));
    const before = await today();
    const after = await today(h.bob);
    expect(after.available).toEqual(before.available);
    expect(after.allocation).toEqual(before.allocation);
    expect(
      after.cycleBills.map((b) => [b.dueOn, b.amount, b.partPaid, b.paidOn]),
    ).toEqual(
      before.cycleBills.map((b) => [b.dueOn, b.amount, b.partPaid, b.paidOn]),
    );
    // The same bills, but for the references, which are new entry IDs.
    const bills = (got: typeof bundle) =>
      got.bills.map(({ payments, ...rest }) => ({
        ...rest,
        payments: payments
          .map(({ transaction, ...payment }) => {
            expect(transaction).toBeDefined();
            return JSON.stringify(payment);
          })
          .sort(),
      }));
    expect(bills(await exported(h.bob))).toEqual(bills(bundle));
  });

  it('refuses amounts that pass what the entry took', async () => {
    await payBoth();
    const bundle = await exported(h.alice);
    const [first] = bundle.bills.flatMap((b) => b.payments);
    if (first?.amount !== undefined) first.amount.amountMinor = 200_000;
    const response = await h.bob.post('/v1/import', bundle);
    expect(code(response)).toBe('amounts_do_not_match');
    expect((await exported(h.bob)).bills).toEqual([]);
  });

  it('refuses a shared entry without amounts', async () => {
    await payBoth();
    const bundle = await exported(h.alice);
    for (const payment of bundle.bills.flatMap((b) => b.payments)) {
      delete payment.amount;
      delete payment.due;
    }
    const response = await h.bob.post('/v1/import', bundle);
    expect(response.status).toBeGreaterThanOrEqual(400);
  });
});
