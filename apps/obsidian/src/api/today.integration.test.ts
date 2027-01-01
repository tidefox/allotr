import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { TestClient, TestResponse } from './testing/http-client.ts';
import { startWithTwoUsers, userIdOf, type TwoUsers } from './testing/users.ts';

// Today's figures, ledger settings, exchange rates and bills through the
// API against real SQLite and migrations (FR-C2, FR-C4, FR-C5, FR-X2). The
// clock is fixed so the users joined on 15 March 2026 (UTC) and payday
// defaults to the 1st. All figures are made up.

type Money = { amountMinor: number; currency: string };
type Today = {
  today: string;
  cycle: { openedOn: string; openedBy: string | null; payday: string };
  cycleEnd: string;
  overdue: boolean;
  daysLeft: number;
  available: Money;
  startOfDay: Money;
  spentToday: Money;
  billsPaidToday: Money;
  todayAllowance: Money;
  leftToday: Money;
  liveDaily: Money;
  cycleSpent: Money;
  paceSpent: Money;
  paceDiff: Money;
  catchUp: object | null;
  allowanceChange: Money | null;
  allocation: {
    start: Money;
    paycheck: Money;
    carried: Money;
    paidBills: Money;
    savings: Money;
    spent: Money;
    reserved: Money;
    owed?: Money;
    free: Money;
    other: Money;
    shareBp: Record<
      'paidBills' | 'savings' | 'spent' | 'reserved' | 'free' | 'other',
      number
    > & { owed?: number };
  };
  reserved: Money;
  reservedBills: Money;
  reservedIous: Money;
  billsDue: {
    billId: string;
    name: string;
    dueOn: string;
    amount: Money;
    price: Money | null;
  }[];
  cycleBills: {
    billId: string;
    dueOn: string;
    amount: Money;
    paidOn: string | null;
  }[];
  missingRates: string[];
};
type Bill = {
  id: string;
  amount: Money;
  active: boolean;
  payments: { dueOn: string; paidOn: string; transactionId: string | null }[];
};
type Rate = {
  id: string;
  base: string;
  quote: string;
  rate: string;
  asOf: string;
};

const started = new Date('2026-03-15T12:00:00Z');
let clock = started;
let h: TwoUsers;

beforeAll(async () => {
  h = await startWithTwoUsers({ now: () => clock });
  // Sign-up stamps users with the real clock; the first cycle opens on the
  // day a user joined, so move that day to the fixed clock.
  await h.db
    .updateTable('users')
    .set({ created_at: started.toISOString() })
    .execute();
});

afterAll(async () => {
  await h.close();
});

const usd = (amountMinor: number) => ({ amountMinor, currency: 'USD' });
const eur = (amountMinor: number) => ({ amountMinor, currency: 'EUR' });

function code(response: TestResponse): unknown {
  return (response.body as { code?: string }).code;
}

async function today(client: TestClient): Promise<Today> {
  const response = await client.get('/v1/today');
  expect(response.status).toBe(200);
  return response.body as Today;
}

async function openAccount(
  client: TestClient,
  name: string,
  opening: Money,
): Promise<string> {
  const response = await client.post('/v1/accounts', {
    name,
    currency: opening.currency,
    openingBalance: opening,
  });
  expect(response.status).toBe(201);
  return (response.body as { id: string }).id;
}

async function categoryId(client: TestClient, name: string): Promise<string> {
  const list = await client.get('/v1/categories');
  const found = (
    list.body as { categories: { id: string; name: string }[] }
  ).categories.find((c) => c.name === name);
  if (found === undefined) throw new Error(`no category ${name}`);
  return found.id;
}

async function patchSettings(
  client: TestClient,
  body: Record<string, unknown>,
): Promise<TestResponse> {
  return client.patch('/v1/settings/ledger', body);
}

describe('today for a new user', () => {
  it('starts the first cycle on the day the user joined', async () => {
    expect(await today(h.alice)).toEqual({
      today: '2026-03-15',
      cycle: { openedOn: '2026-03-15', openedBy: null, payday: '2026-04-01' },
      cycleEnd: '2026-04-01',
      overdue: false,
      daysLeft: 17,
      available: usd(0),
      onBudget: usd(0),
      reserved: usd(0),
      reservedBills: usd(0),
      reservedIous: usd(0),
      startOfDay: usd(0),
      spentToday: usd(0),
      spreadToday: usd(0),
      cycleSpread: usd(0),
      billsPaidToday: usd(0),
      todayAllowance: usd(0),
      leftToday: usd(0),
      liveDaily: usd(0),
      dailyMode: 'free',
      held: usd(0),
      dailyBase: usd(0),
      cycleSpent: usd(0),
      paceSpent: usd(0),
      paceDiff: usd(0),
      catchUp: null,
      // The first day has no yesterday to compare with.
      allowanceChange: null,
      allocation: {
        start: usd(0),
        paycheck: usd(0),
        carried: usd(0),
        paidBills: usd(0),
        savings: usd(0),
        spent: usd(0),
        reserved: usd(0),
        free: usd(0),
        other: usd(0),
        shareBp: {
          paidBills: 0,
          savings: 0,
          spent: 0,
          reserved: 0,
          free: 0,
          other: 0,
        },
      },
      billsDue: [],
      cycleBills: [],
      missingRates: [],
    });
  });

  it('needs a signed-in user', async () => {
    const anonymous = await h.app.request('/v1/today');
    expect(anonymous.status).toBe(401);
  });
});

describe('daily figures', () => {
  let everyday: string;
  let groceries: string;

  beforeAll(async () => {
    everyday = await openAccount(h.alice, 'Everyday', usd(170000));
    groceries = await categoryId(h.alice, 'Groceries');
  });

  const spend = (amountMinor: number, occurredOn?: string) =>
    h.alice.post('/v1/transactions', {
      kind: 'expense',
      accountId: everyday,
      amount: usd(amountMinor),
      categoryId: groceries,
      ...(occurredOn === undefined ? {} : { occurredOn }),
    });

  it('splits the start of the day over the days left', async () => {
    expect((await spend(2500)).status).toBe(201);
    expect(await today(h.alice)).toMatchObject({
      available: usd(167500),
      startOfDay: usd(170000),
      spentToday: usd(2500),
      todayAllowance: usd(10000),
      leftToday: usd(7500),
      // 167500 / 17 = 9852.94, rounded down.
      liveDaily: usd(9852),
      cycleSpent: usd(2500),
      paceSpent: usd(2500),
      // 170,000 over the 17 days is 10,000 a day: 7,500 under pace.
      paceDiff: usd(7500),
      // The 170,000 the account opened with, less the 2,500 spent.
      allocation: {
        start: usd(170000),
        paycheck: usd(0),
        carried: usd(170000),
        paidBills: usd(0),
        savings: usd(0),
        spent: usd(2500),
        reserved: usd(0),
        free: usd(167500),
      },
    });
  });

  it("changes today's figures for a back-dated entry, and back on undo", async () => {
    const response = await spend(3400, '2026-03-14');
    expect(response.status).toBe(201);
    expect(await today(h.alice)).toMatchObject({
      available: usd(164100),
      startOfDay: usd(166600),
      spentToday: usd(2500),
      todayAllowance: usd(9800),
      leftToday: usd(7300),
      liveDaily: usd(9652),
      // The cycle opened on the 15th, so the 14th is not in it.
      cycleSpent: usd(2500),
    });

    const { id } = response.body as { id: string };
    expect(
      (await h.alice.post(`/v1/transactions/${id}/reverse`, {})).status,
    ).toBe(201);
    expect(await today(h.alice)).toMatchObject({
      available: usd(167500),
      todayAllowance: usd(10000),
    });
  });

  describe('bills', () => {
    let rent: Bill;

    it('reserves a bill due in the cycle until it is paid', async () => {
      const created = await h.alice.post('/v1/bills', {
        name: 'Rent',
        amount: usd(30000),
        accountId: everyday,
        dueDay: 20,
      });
      expect(created.status).toBe(201);
      rent = created.body as Bill;
      expect(rent).toMatchObject({ amount: usd(30000), active: true });
      expect((await today(h.alice)).available).toEqual(usd(137500));

      // Paying records the expense as it releases the reserve, so what is
      // available stays the same.
      const paid = await h.alice.post(`/v1/bills/${rent.id}/payments`, {
        dueOn: '2026-03-20',
        paid: usd(30000),
        categoryId: groceries,
      });
      expect(paid.status).toBe(201);
      const [payment] = (paid.body as Bill).payments;
      expect(payment).toEqual({
        dueOn: '2026-03-20',
        paidOn: '2026-03-15',
        transactionId: payment?.transactionId,
        recorded: true,
        paid: usd(30000),
        price: null,
      });
      expect(payment?.transactionId).toMatch(/./);
      expect((await today(h.alice)).available).toEqual(usd(137500));
      // The payment is named apart from the day's spending.
      expect(await today(h.alice)).toMatchObject({
        spentToday: usd(2500),
        billsPaidToday: usd(30000),
      });
      expect((await today(h.alice)).cycleBills).toEqual([
        {
          billId: rent.id,
          dueOn: '2026-03-20',
          amount: usd(30000),
          paidOn: '2026-03-15',
          skippedOn: null,
        },
      ]);

      const again = await h.alice.post(`/v1/bills/${rent.id}/payments`, {
        dueOn: '2026-03-20',
        paid: usd(30000),
        categoryId: groceries,
      });
      expect(again.status).toBe(409);
      expect(code(again)).toBe('bill_already_paid');

      const undone = await h.alice.delete(
        `/v1/bills/${rent.id}/payments/2026-03-20`,
      );
      expect(undone.status).toBe(200);
      expect((undone.body as Bill).payments).toEqual([]);
      expect((await today(h.alice)).available).toEqual(usd(137500));
      expect((await today(h.alice)).billsPaidToday).toEqual(usd(0));
      expect((await today(h.alice)).cycleBills).toEqual([
        {
          billId: rent.id,
          dueOn: '2026-03-20',
          amount: usd(30000),
          paidOn: null,
          skippedOn: null,
        },
      ]);
    });

    it('lists a due date that has passed unpaid until it is paid', async () => {
      expect((await today(h.alice)).billsDue).toEqual([]);
      clock = new Date('2026-03-21T12:00:00Z');
      try {
        expect((await today(h.alice)).billsDue).toEqual([
          {
            billId: rent.id,
            name: 'Rent',
            dueOn: '2026-03-20',
            amount: usd(30000),
            price: null,
          },
        ]);
        const paid = await h.alice.post(`/v1/bills/${rent.id}/payments`, {
          dueOn: '2026-03-20',
          paidOn: '2026-03-15',
          paid: usd(30000),
          categoryId: groceries,
        });
        expect(paid.status).toBe(201);
        expect((await today(h.alice)).billsDue).toEqual([]);
        expect(
          (await h.alice.delete(`/v1/bills/${rent.id}/payments/2026-03-20`))
            .status,
        ).toBe(200);
      } finally {
        clock = started;
      }
    });

    it('only accepts payments for real due dates and entries', async () => {
      const wrongDay = await h.alice.post(`/v1/bills/${rent.id}/payments`, {
        dueOn: '2026-03-21',
        paid: usd(30000),
        categoryId: groceries,
      });
      expect(wrongDay.status).toBe(400);
      expect(code(wrongDay)).toBe('not_a_due_date');

      const unknownEntry = await h.alice.post(`/v1/bills/${rent.id}/payments`, {
        dueOn: '2026-03-20',
        transactionId: 'no-such-entry',
      });
      expect(unknownEntry.status).toBe(404);
      expect(code(unknownEntry)).toBe('transaction_not_found');

      const notPaid = await h.alice.delete(
        `/v1/bills/${rent.id}/payments/2026-04-20`,
      );
      expect(notPaid.status).toBe(404);
      expect(code(notPaid)).toBe('payment_not_found');
    });

    it('records or links an entry with every payment', async () => {
      const markOnly = await h.alice.post(`/v1/bills/${rent.id}/payments`, {
        dueOn: '2026-03-20',
      });
      expect(markOnly.status).toBe(400);
      expect((await today(h.alice)).available).toEqual(usd(137500));
    });

    it('links only an entry in effect that paid from the account', async () => {
      const spare = await openAccount(h.alice, 'Spare', usd(0));
      const link = (transactionId: string, dueOn = '2026-03-20') =>
        h.alice.post(`/v1/bills/${rent.id}/payments`, { dueOn, transactionId });
      const idOf = (response: TestResponse) =>
        (response.body as { id: string }).id;

      // Moving money into the account does not pay the bill.
      const topUp = await h.alice.post('/v1/transactions', {
        kind: 'transfer',
        fromAccountId: spare,
        toAccountId: everyday,
        sent: usd(30000),
      });
      expect(topUp.status).toBe(201);
      const notPayment = await link(idOf(topUp));
      expect(notPayment.status).toBe(400);
      expect(code(notPayment)).toBe('not_a_bill_payment');

      const undone = await spend(30000, '2026-03-14');
      expect(
        (await h.alice.post(`/v1/transactions/${idOf(undone)}/reverse`, {}))
          .status,
      ).toBe(201);
      const gone = await link(idOf(undone));
      expect(gone.status).toBe(409);
      expect(code(gone)).toBe('transaction_undone');

      const payment = await spend(30000, '2026-03-14');
      const linked = await link(idOf(payment));
      expect(linked.status).toBe(201);
      expect((linked.body as Bill).payments).toEqual([
        {
          dueOn: '2026-03-20',
          paidOn: '2026-03-14',
          transactionId: idOf(payment),
          recorded: false,
          paid: usd(30000),
          price: null,
        },
      ]);
      const twice = await link(idOf(payment), '2026-04-20');
      expect(twice.status).toBe(409);
      expect(code(twice)).toBe('transaction_already_linked');

      // Undoing a linked mark keeps its entry.
      expect(
        (await h.alice.delete(`/v1/bills/${rent.id}/payments/2026-03-20`))
          .status,
      ).toBe(200);
      expect(
        (await h.alice.get(`/v1/transactions/${idOf(payment)}`)).body,
      ).toMatchObject({ reversedById: null });
      expect(
        (await h.alice.post(`/v1/transactions/${idOf(payment)}/reverse`, {}))
          .status,
      ).toBe(201);
      expect(
        (await h.alice.post(`/v1/transactions/${idOf(topUp)}/reverse`, {}))
          .status,
      ).toBe(201);
    });

    it("refuses an amount outside the account's currency", async () => {
      const response = await h.alice.post('/v1/bills', {
        name: 'Streaming',
        amount: eur(1299),
        accountId: everyday,
        dueDay: 3,
      });
      expect(response.status).toBe(400);
      expect(code(response)).toBe('currency_mismatch');
    });

    it('moves a bill to another account of the same currency', async () => {
      const spare = await openAccount(h.alice, 'Spare card', usd(0));
      const euros = await openAccount(h.alice, 'Euro card', eur(0));
      const phone = (
        await h.alice.post('/v1/bills', {
          name: 'Phone',
          amount: usd(1500),
          accountId: everyday,
          dueDay: 28,
        })
      ).body as Bill;

      const moved = await h.alice.patch(`/v1/bills/${phone.id}`, {
        accountId: spare,
      });
      expect(moved.status).toBe(200);
      expect(moved.body).toMatchObject({ accountId: spare, amount: usd(1500) });

      // The currency of the amount and the account must still agree.
      const mismatch = await h.alice.patch(`/v1/bills/${phone.id}`, {
        accountId: euros,
      });
      expect(mismatch.status).toBe(400);
      expect(code(mismatch)).toBe('currency_mismatch');
      const both = await h.alice.patch(`/v1/bills/${phone.id}`, {
        accountId: euros,
        amount: eur(1400),
      });
      expect(both.body).toMatchObject({ accountId: euros, amount: eur(1400) });

      expect(
        (await h.bob.patch(`/v1/bills/${phone.id}`, { accountId: spare }))
          .status,
      ).toBe(404);
      const missing = await h.alice.patch(`/v1/bills/${phone.id}`, {
        accountId: 'nope',
      });
      expect(code(missing)).toBe('account_not_found');
      expect((await h.alice.delete(`/v1/bills/${phone.id}`)).status).toBe(204);
    });

    it("keeps each user's bills to themselves", async () => {
      expect((await h.bob.get(`/v1/bills/${rent.id}`)).status).toBe(404);
      expect((await h.bob.delete(`/v1/bills/${rent.id}`)).status).toBe(404);
      expect((await h.bob.get('/v1/bills')).body as { bills: Bill[] }).toEqual({
        bills: [],
      });
    });

    it('stops reserving an inactive or deleted bill', async () => {
      const inactive = await h.alice.patch(`/v1/bills/${rent.id}`, {
        active: false,
      });
      expect(inactive.status).toBe(200);
      expect((await today(h.alice)).available).toEqual(usd(167500));

      expect(
        (await h.alice.patch(`/v1/bills/${rent.id}`, { active: true })).status,
      ).toBe(200);
      expect((await today(h.alice)).available).toEqual(usd(137500));

      expect((await h.alice.delete(`/v1/bills/${rent.id}`)).status).toBe(204);
      expect((await h.alice.get(`/v1/bills/${rent.id}`)).status).toBe(404);
      expect((await today(h.alice)).available).toEqual(usd(167500));
    });
  });

  it('leaves linked bill payments and reconcile adjustments out of pace', async () => {
    const water = (
      await h.alice.post('/v1/bills', {
        name: 'Water',
        amount: usd(5000),
        accountId: everyday,
        dueDay: 25,
      })
    ).body as Bill;
    const payment = await spend(5000);
    expect(payment.status).toBe(201);
    const paymentId = (payment.body as { id: string }).id;
    expect(
      (
        await h.alice.post(`/v1/bills/${water.id}/payments`, {
          dueOn: '2026-03-25',
          transactionId: paymentId,
        })
      ).status,
    ).toBe(201);
    // Paying the bill is spending, but its reserve was already set aside.
    expect(await today(h.alice)).toMatchObject({
      available: usd(162500),
      cycleSpent: usd(7500),
      paceSpent: usd(2500),
      // The linked payment is a paid bill, not spending.
      allocation: {
        start: usd(170000),
        paidBills: usd(5000),
        savings: usd(0),
        spent: usd(2500),
        reserved: usd(0),
        free: usd(162500),
      },
    });

    const reconciled = await h.alice.post(
      `/v1/accounts/${everyday}/reconcile`,
      { balance: usd(161300), adjust: true },
    );
    expect(reconciled.status).toBe(200);
    const adjustment = (reconciled.body as { adjustment: { id: string } })
      .adjustment;
    // The adjustment still lowers what is available.
    expect(await today(h.alice)).toMatchObject({
      available: usd(161300),
      cycleSpent: usd(7500),
      paceSpent: usd(2500),
      // The adjustment is not spending; it has a part of its own.
      allocation: {
        start: usd(170000),
        paidBills: usd(5000),
        savings: usd(0),
        spent: usd(2500),
        adjustments: usd(1200),
        reserved: usd(0),
        free: usd(161300),
      },
    });

    for (const id of [adjustment.id, paymentId]) {
      expect(
        (await h.alice.post(`/v1/transactions/${id}/reverse`, {})).status,
      ).toBe(201);
    }
    expect((await h.alice.delete(`/v1/bills/${water.id}`)).status).toBe(204);
    expect(await today(h.alice)).toMatchObject({
      available: usd(167500),
      cycleSpent: usd(2500),
      paceSpent: usd(2500),
    });
  });
});

describe('cycle allocation', () => {
  // Its own server, so the other users' figures are left as they were.
  let own: TwoUsers;

  beforeAll(async () => {
    own = await startWithTwoUsers({ now: () => clock });
    await own.db
      .updateTable('users')
      .set({ created_at: started.toISOString() })
      .execute();
  });

  afterAll(async () => {
    await own.close();
  });

  it('splits the start into spending, savings and what is left', async () => {
    const everyday = await openAccount(own.alice, 'Everyday', usd(100000));
    const rainy = (
      await own.alice.post('/v1/accounts', {
        name: 'Rainy day',
        currency: 'USD',
        budgetGroup: 'off',
        openingBalance: usd(5000),
      })
    ).body as { id: string };
    expect(
      (
        await own.alice.post('/v1/transactions', {
          kind: 'transfer',
          fromAccountId: everyday,
          toAccountId: rainy.id,
          sent: usd(20000),
        })
      ).status,
    ).toBe(201);
    expect(
      (
        await own.alice.post('/v1/transactions', {
          kind: 'expense',
          accountId: everyday,
          amount: usd(3000),
          categoryId: await categoryId(own.alice, 'Groceries'),
        })
      ).status,
    ).toBe(201);
    const figures = await today(own.alice);
    // The savings account's own opening balance was never on budget.
    expect(figures.allocation).toEqual({
      start: usd(100000),
      paycheck: usd(0),
      carried: usd(100000),
      paidBills: usd(0),
      savings: usd(20000),
      spent: usd(3000),
      reserved: usd(0),
      free: usd(77000),
      other: usd(0),
      shareBp: {
        paidBills: 0,
        savings: 2000,
        spent: 300,
        reserved: 0,
        free: 7700,
        other: 0,
      },
    });
    expect(figures.available).toEqual(figures.allocation.free);
  });

  it('splits the start into the paycheck and what was carried over', async () => {
    const everyday = (
      (await own.alice.get('/v1/accounts')).body as {
        accounts: { id: string; name: string }[];
      }
    ).accounts.find((a) => a.name === 'Everyday');
    expect(everyday).toBeDefined();
    const paid = await own.alice.post('/v1/transactions', {
      kind: 'income',
      accountId: everyday?.id,
      amount: usd(40000),
      categoryId: await categoryId(own.alice, 'Paycheck'),
    });
    expect(paid.status).toBe(201);
    const { allocation } = await today(own.alice);
    expect(allocation.paycheck).toEqual(usd(40000));
    expect(allocation.carried).toEqual(usd(100000));
    expect(allocation.start).toEqual(usd(140000));
  });

  it('keeps money lent under other, and splits the reserve into bills and what is owed', async () => {
    const card = await openAccount(own.bob, 'Card', usd(100000));
    const lent = await own.bob.post('/v1/ious', {
      direction: 'owed-to-me',
      accountId: card,
      people: [{ person: 'Sam Example', amount: usd(4000) }],
    });
    expect(lent.status).toBe(201);
    const borrowed = await own.bob.post('/v1/ious', {
      direction: 'owed-by-me',
      accountId: card,
      people: [{ person: 'Alex Example', amount: usd(6000) }],
    });
    expect(borrowed.status).toBe(201);
    const bill = await own.bob.post('/v1/bills', {
      name: 'Rent',
      amount: usd(30000),
      accountId: card,
      dueDay: 20,
    });
    expect(bill.status).toBe(201);
    const figures = await today(own.bob);
    // Lending is neither spending nor savings; the borrowed 6,000 came in
    // as cash but is reserved, with the 30,000 rent.
    expect(figures.allocation).toMatchObject({
      savings: usd(0),
      spent: usd(0),
      reserved: usd(30000),
      owed: usd(6000),
    });
    expect(figures.reservedBills).toEqual(usd(30000));
    expect(figures.reservedIous).toEqual(usd(6000));
    expect(figures.reserved).toEqual(usd(36000));
    const a = figures.allocation;
    expect(
      [
        a.paidBills,
        a.savings,
        a.spent,
        a.reserved,
        a.owed,
        a.free,
        a.other,
      ].reduce((sum, part) => sum + (part?.amountMinor ?? 0), 0),
    ).toBe(a.start.amountMinor);
    expect(a.other.amountMinor).not.toBe(0);
    expect(a.paycheck.amountMinor + a.carried.amountMinor).toBe(
      a.start.amountMinor,
    );
    // Shares are of the start; a part that is not positive has none.
    for (const [name, share] of Object.entries(a.shareBp)) {
      expect(share).toBeGreaterThanOrEqual(0);
      expect(share).toBeLessThanOrEqual(10000);
      const part = a[name as keyof typeof a.shareBp];
      if ((part?.amountMinor ?? 0) <= 0) expect(share).toBe(0);
    }
  });
});

describe('paceDiff', () => {
  it('turns negative once spending runs ahead of the even pace', async () => {
    const own = await startWithTwoUsers({ now: () => clock });
    try {
      await own.db
        .updateTable('users')
        .set({ created_at: started.toISOString() })
        .execute();
      const everyday = await openAccount(own.alice, 'Everyday', usd(170000));
      const groceries = await categoryId(own.alice, 'Groceries');
      const spendNow = (amountMinor: number) =>
        own.alice.post('/v1/transactions', {
          kind: 'expense',
          accountId: everyday,
          amount: usd(amountMinor),
          categoryId: groceries,
        });
      // Day 1 of 17: 170,000 spreads to 10,000 a day.
      expect((await spendNow(14000)).status).toBe(201);
      const over = await today(own.alice);
      expect(over.paceDiff).toEqual(usd(-4000));
      expect(over.paceDiff.amountMinor).toBe(
        10000 - over.paceSpent.amountMinor,
      );
    } finally {
      await own.close();
    }
  });
});

describe('ledger settings', () => {
  it('has defaults for a new user', async () => {
    const response = await h.alice.get('/v1/settings/ledger');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      locale: 'en-US',
      timeZone: 'UTC',
      defaultCurrency: 'USD',
      paydayRule: 'fixed',
      paydayDay: 1,
      paydayOverride: null,
      countSavingsInDaily: false,
      budgetPeriod: 'cycle',
      dailyMode: 'free',
      outsideConsumesBudgets: false,
      payYourselfFirst: null,
      emergencyMonths: 3,
      iouWriteOffAfterDays: 90,
      entryTimes: 'off',
      reportPeriod: 'cycle',
      categoryCards: 'top',
    });
  });

  it('keeps the report views per user', async () => {
    expect(
      (
        await patchSettings(h.alice, {
          reportPeriod: 'month',
          categoryCards: 'all',
        })
      ).body,
    ).toMatchObject({ reportPeriod: 'month', categoryCards: 'all' });
    expect((await h.bob.get('/v1/settings/ledger')).body).toMatchObject({
      reportPeriod: 'cycle',
      categoryCards: 'top',
    });
    expect(
      (await patchSettings(h.alice, { reportPeriod: 'week' })).status,
    ).toBe(400);
    await patchSettings(h.alice, {
      reportPeriod: 'cycle',
      categoryCards: 'top',
    });
  });

  it('predicts payday by rule and keeps the rule per user', async () => {
    expect(
      (await patchSettings(h.alice, { paydayRule: 'last-working-day' })).body,
    ).toMatchObject({ paydayRule: 'last-working-day', paydayDay: 1 });
    // 31 March 2026 is a Tuesday.
    expect(await today(h.alice)).toMatchObject({
      cycleEnd: '2026-03-31',
      daysLeft: 16,
    });
    expect((await h.bob.get('/v1/settings/ledger')).body).toMatchObject({
      paydayRule: 'fixed',
    });

    // Manual: the day is only a stand-in until a date is set.
    await patchSettings(h.alice, { paydayRule: 'manual', paydayDay: 20 });
    expect(await today(h.alice)).toMatchObject({ cycleEnd: '2026-03-20' });
    await patchSettings(h.alice, { paydayOverride: '2026-03-27' });
    expect(await today(h.alice)).toMatchObject({ cycleEnd: '2026-03-27' });

    const invalid = await patchSettings(h.alice, { paydayRule: 'sometimes' });
    expect(invalid.status).toBe(400);

    // The users share one database across tests: put the defaults back.
    await patchSettings(h.alice, {
      paydayRule: 'fixed',
      paydayDay: 1,
      paydayOverride: null,
    });
  });

  it('moves payday by day of month and by override', async () => {
    expect((await patchSettings(h.alice, { paydayDay: 20 })).status).toBe(200);
    expect(await today(h.alice)).toMatchObject({
      cycleEnd: '2026-03-20',
      daysLeft: 5,
    });

    const overridden = await patchSettings(h.alice, {
      paydayOverride: '2026-03-25',
    });
    expect(overridden.body).toMatchObject({
      paydayDay: 20,
      paydayOverride: '2026-03-25',
    });
    expect(await today(h.alice)).toMatchObject({
      cycle: { payday: '2026-03-25' },
      daysLeft: 10,
    });

    await patchSettings(h.alice, { paydayOverride: null, paydayDay: 1 });
    expect((await today(h.alice)).cycleEnd).toBe('2026-04-01');
  });

  it("takes the user's calendar day from the time zone", async () => {
    // 12:00 UTC on 15 March is already 16 March at UTC+14.
    const changed = await patchSettings(h.alice, {
      timeZone: 'Pacific/Kiritimati',
    });
    expect(changed.status).toBe(200);
    expect((await today(h.alice)).today).toBe('2026-03-16');
    await patchSettings(h.alice, { timeZone: 'UTC' });
    expect((await today(h.alice)).today).toBe('2026-03-15');
  });

  it('canonicalizes the locale and refuses unknown values', async () => {
    const locale = await patchSettings(h.alice, { locale: 'en-gb' });
    expect(locale.body).toMatchObject({ locale: 'en-GB' });

    const zone = await patchSettings(h.alice, { timeZone: 'Mars/Olympus' });
    expect(zone.status).toBe(400);
    expect(code(zone)).toBe('invalid_time_zone');

    const badLocale = await patchSettings(h.alice, { locale: 'not a locale' });
    expect(badLocale.status).toBe(400);
    expect(code(badLocale)).toBe('invalid_locale');

    expect((await patchSettings(h.alice, {})).status).toBe(400);
    expect(
      (await patchSettings(h.alice, { defaultCurrency: 'XYZ' })).status,
    ).toBe(400);
  });

  it('marks payday overdue once it passes without a paycheck', async () => {
    await patchSettings(h.alice, { paydayOverride: '2026-03-17' });
    clock = new Date('2026-03-18T12:00:00Z');
    try {
      expect(await today(h.alice)).toMatchObject({
        today: '2026-03-18',
        cycle: { payday: '2026-03-17' },
        overdue: true,
        cycleEnd: '2026-03-19',
        daysLeft: 1,
      });
    } finally {
      clock = started;
      await patchSettings(h.alice, { paydayOverride: null });
    }
  });
});

describe('default currency and exchange rates', () => {
  let bobId: string;
  let checking: string;
  let rate: Rate;

  beforeAll(async () => {
    bobId = await userIdOf(h.bob);
    checking = await openAccount(h.bob, 'Checking', usd(100000));
    await openAccount(h.bob, 'Euro account', eur(50000));
  });

  async function postingCount(): Promise<number> {
    const { n } = await h.db
      .selectFrom('postings')
      .select(h.db.fn.countAll<number>().as('n'))
      .where('user_id', '=', bobId)
      .executeTakeFirstOrThrow();
    return n;
  }

  it('leaves out a currency without a rate and flags it', async () => {
    expect(await today(h.bob)).toMatchObject({
      available: usd(100000),
      missingRates: ['EUR'],
    });
  });

  it('converts with a manual rate, replacing one of the same day', async () => {
    const created = await h.bob.post('/v1/rates', {
      base: 'EUR',
      quote: 'USD',
      rate: '1.2',
    });
    expect(created.status).toBe(201);
    rate = created.body as Rate;
    expect(rate).toMatchObject({
      base: 'EUR',
      quote: 'USD',
      asOf: '2026-03-15',
    });
    expect(await today(h.bob)).toMatchObject({
      available: usd(160000),
      missingRates: [],
    });

    const replaced = await h.bob.post('/v1/rates', {
      base: 'EUR',
      quote: 'USD',
      rate: '1.1',
      asOf: '2026-03-15',
    });
    expect(replaced.status).toBe(200);
    expect(replaced.body).toMatchObject({ id: rate.id, rate: '1.1' });
    expect((await today(h.bob)).available).toEqual(usd(155000));
  });

  it('switches the default currency without touching the ledger', async () => {
    const postings = await postingCount();
    const balance = (await h.bob.get(`/v1/accounts/${checking}`)).body;

    const switched = await patchSettings(h.bob, { defaultCurrency: 'EUR' });
    expect(switched.status).toBe(200);
    // 50000 EUR plus 100000 USD at 1.1 USD per EUR (90909.09, half to even).
    expect(await today(h.bob)).toMatchObject({
      available: eur(140909),
      missingRates: [],
    });

    expect(await postingCount()).toBe(postings);
    expect((await h.bob.get(`/v1/accounts/${checking}`)).body).toEqual(balance);
  });

  it('uses only rates dated on or before the day', async () => {
    const deleted = await h.bob.delete(`/v1/rates/${rate.id}`);
    expect(deleted.status).toBe(204);
    const future = await h.bob.post('/v1/rates', {
      base: 'USD',
      quote: 'EUR',
      rate: '0.8',
      asOf: '2026-03-16',
    });
    expect(future.status).toBe(201);
    expect(await today(h.bob)).toMatchObject({
      available: eur(50000),
      missingRates: ['USD'],
    });
  });

  it('lists rates newest first and keeps them to their user', async () => {
    await h.bob.post('/v1/rates', { base: 'GBP', quote: 'EUR', rate: '1.15' });
    const all = (await h.bob.get('/v1/rates')).body as { rates: Rate[] };
    expect(all.rates.map((r) => [r.base, r.quote, r.asOf])).toEqual([
      ['USD', 'EUR', '2026-03-16'],
      ['GBP', 'EUR', '2026-03-15'],
    ]);
    const usdOnly = (await h.bob.get('/v1/rates?currency=USD')).body as {
      rates: Rate[];
    };
    expect(usdOnly.rates).toHaveLength(1);

    expect((await h.alice.get('/v1/rates')).body).toEqual({ rates: [] });
    const [first] = all.rates;
    expect((await h.alice.delete(`/v1/rates/${first?.id ?? ''}`)).status).toBe(
      404,
    );
  });

  it('refuses a rate between one currency and itself', async () => {
    const response = await h.bob.post('/v1/rates', {
      base: 'EUR',
      quote: 'EUR',
      rate: '1',
    });
    expect(response.status).toBe(400);
  });
});
