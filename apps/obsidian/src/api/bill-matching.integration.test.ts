import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  billCandidatesSchema,
  billMatchListSchema,
  billSchema,
  transactionSchema,
} from '@allotr/shared';
import type { TestClient, TestResponse } from './testing/http-client.ts';
import { startWithTwoUsers, type TwoUsers } from './testing/users.ts';

// A bill's payment logged by hand: suggested, linked only on confirmation,
// and the link kept with its entry through every change (docs/domain.md
// "Matching a bill payment"). The clock is fixed at 15 March 2026 (UTC); a
// 200.00 rent is due on the 20th from 1,000.00 on budget. Made-up figures.

const started = new Date('2026-03-15T12:00:00Z');
const eur = (amountMinor: number) => ({ amountMinor, currency: 'EUR' });
const due = '2026-03-20';

let h: TwoUsers;
let everyday: string;
let other: string;
let housing: string;
let food: string;
let rent: string;

const code = (response: TestResponse) =>
  (response.body as { code?: string }).code;

async function ok(response: Promise<TestResponse>): Promise<TestResponse> {
  const got = await response;
  expect(got.status, JSON.stringify(got.body)).toBeLessThan(300);
  return got;
}

async function available(client: TestClient = h.alice): Promise<number> {
  const response = await ok(client.get('/v1/today'));
  return (response.body as { available: { amountMinor: number } }).available
    .amountMinor;
}

async function account(name: string, balance: number): Promise<string> {
  const made = await ok(
    h.alice.post('/v1/accounts', {
      name,
      currency: 'EUR',
      openingBalance: eur(balance),
    }),
  );
  return (made.body as { id: string }).id;
}

async function category(name: string): Promise<string> {
  const list = await ok(h.alice.get('/v1/categories'));
  const found = (
    list.body as { categories: { id: string; name: string }[] }
  ).categories.find((c) => c.name === name);
  if (found === undefined) throw new Error(`no category ${name}`);
  return found.id;
}

async function incomeCategory(): Promise<string> {
  const list = await ok(h.alice.get('/v1/categories'));
  const found = (
    list.body as { categories: { id: string; kind: string }[] }
  ).categories.find((c) => c.kind === 'income');
  return found?.id ?? '';
}

const expense = (over: Record<string, unknown> = {}) => ({
  kind: 'expense',
  accountId: everyday,
  amount: eur(20_000),
  categoryId: housing,
  note: 'Rent',
  ...over,
});

async function log(over: Record<string, unknown> = {}): Promise<string> {
  const made = await ok(h.alice.post('/v1/transactions', expense(over)));
  return (made.body as { id: string }).id;
}

async function matches(client: TestClient = h.alice) {
  const list = await ok(client.get('/v1/bills/matches'));
  return billMatchListSchema.parse(list.body).matches;
}

async function bill() {
  return billSchema.parse((await ok(h.alice.get(`/v1/bills/${rent}`))).body);
}

async function entry(id: string) {
  return transactionSchema.parse(
    (await ok(h.alice.get(`/v1/transactions/${id}`))).body,
  );
}

const link = (transactionId: string, dueOn = due) =>
  h.alice.post(`/v1/bills/${rent}/payments`, { dueOn, transactionId });

const unlink = (query = '') =>
  h.alice.delete(`/v1/bills/${rent}/payments/${due}${query}`);

async function edit(id: string, over: Record<string, unknown>) {
  const done = await ok(
    h.alice.post(`/v1/transactions/${id}/edit`, expense(over)),
  );
  return done.body as {
    replacement: { id: string };
    notices: { code: string }[];
  };
}

beforeEach(async () => {
  h = await startWithTwoUsers({ now: () => started });
  await ok(
    h.alice.patch('/v1/settings/ledger', {
      defaultCurrency: 'EUR',
      paydayRule: 'manual',
      paydayOverride: '2026-04-10',
    }),
  );
  everyday = await account('Everyday', 100_000);
  other = await account('Other', 0);
  housing = await category('Bills and subscriptions');
  food = await category('Food');
  const made = await ok(
    h.alice.post('/v1/bills', {
      name: 'Rent',
      amount: eur(20_000),
      accountId: everyday,
      categoryId: housing,
      dueDay: 20,
    }),
  );
  rent = (made.body as { id: string }).id;
});

afterEach(() => h.close());

describe('a bill payment logged by hand', () => {
  it('counts twice until the suggestion is confirmed: 600, then 800', async () => {
    expect(await available()).toBe(80_000);
    const paid = await log();
    expect(await available()).toBe(60_000);
    expect(await matches()).toEqual([
      {
        billId: rent,
        billName: 'Rent',
        dueOn: due,
        entry: {
          id: paid,
          occurredOn: '2026-03-15',
          note: 'Rent',
          payee: null,
          amount: eur(20_000),
        },
      },
    ]);
    // Suggesting changes nothing.
    expect((await bill()).payments).toEqual([]);

    await ok(link(paid));
    expect(await available()).toBe(80_000);
    expect(await matches()).toEqual([]);
    expect(await entry(paid)).toMatchObject({
      billId: rent,
      billName: 'Rent',
      billDueOn: due,
    });

    await ok(unlink());
    expect(await available()).toBe(60_000);
    expect((await entry(paid)).billId).toBeNull();
    // Unlinked: not suggested again, but still offered.
    expect(await matches()).toEqual([]);
    const offered = billCandidatesSchema.parse(
      (await ok(h.alice.get(`/v1/bills/${rent}/candidates?dueOn=${due}`))).body,
    );
    expect(offered.likely).toEqual([]);
    expect(offered.others.map((e) => e.id)).toEqual([paid]);
  });

  it('remembers a suggestion turned down, also through an edit', async () => {
    const paid = await log();
    const dismiss = { dueOn: due, transactionId: paid };
    await ok(h.alice.post(`/v1/bills/${rent}/dismissals`, dismiss));
    await ok(h.alice.post(`/v1/bills/${rent}/dismissals`, dismiss));
    expect(await matches()).toEqual([]);
    await edit(paid, { note: 'rent' });
    expect(await matches()).toEqual([]);
    // Another entry is still suggested.
    const second = await log();
    expect((await matches()).map((m) => m.entry.id)).toEqual([second]);
  });

  it('matches by payee, and lists likely entries before others', async () => {
    const coffee = await log({
      amount: eur(350),
      categoryId: food,
      note: 'Coffee',
    });
    const paid = await log({ note: 'March', payee: 'Rent', categoryId: food });
    const offered = billCandidatesSchema.parse(
      (await ok(h.alice.get(`/v1/bills/${rent}/candidates?dueOn=${due}`))).body,
    );
    expect(offered.likely.map((e) => e.id)).toEqual([paid]);
    expect(offered.others.map((e) => e.id)).toEqual([coffee]);
  });

  it('never suggests on the amount alone', async () => {
    await log({ note: 'Sofa', categoryId: food });
    expect(await matches()).toEqual([]);
  });

  it('keeps one user’s bills and entries from another', async () => {
    const paid = await log();
    expect(await matches(h.bob)).toEqual([]);
    const dismiss = await h.bob.post(`/v1/bills/${rent}/dismissals`, {
      dueOn: due,
      transactionId: paid,
    });
    expect(dismiss.status).toBe(404);
    const offered = await h.bob.get(
      `/v1/bills/${rent}/candidates?dueOn=${due}`,
    );
    expect(code(offered)).toBe('open_due_date_not_found');
  });

  it('refuses a dismissal it cannot read', async () => {
    const response = await h.alice.post(`/v1/bills/${rent}/dismissals`, {
      dueOn: 'soon',
      transactionId: 7,
    });
    expect(response.status).toBe(400);
  });
});

describe('a link and its entry', () => {
  let paid: string;

  beforeEach(async () => {
    paid = await log();
    await ok(link(paid));
  });

  const paidBy = async () =>
    (await bill()).payments.map((p) => [p.dueOn, p.transactionId]);

  it('follows an edit, and takes the new amount and date', async () => {
    const { replacement, notices } = await edit(paid, {
      amount: eur(21_000),
      occurredOn: '2026-03-16',
    });
    expect(notices).toEqual([]);
    expect((await bill()).payments).toMatchObject([
      {
        transactionId: replacement.id,
        paid: eur(21_000),
        paidOn: '2026-03-16',
      },
    ]);
    expect((await entry(replacement.id)).billId).toBe(rent);
    expect((await entry(paid)).billId).toBeNull();
    expect(await available()).toBe(79_000);
  });

  it('opens the due date when the entry moves to another account', async () => {
    const { replacement, notices } = await edit(paid, { accountId: other });
    expect(notices).toMatchObject([
      { code: 'bill_payment_unlinked', billId: rent, dueOn: due },
    ]);
    expect(await paidBy()).toEqual([]);
    expect((await entry(replacement.id)).billId).toBeNull();
    // The expense left an account on budget, and the rent is reserved.
    expect(await available()).toBe(60_000);
  });

  it('counts again when that edit is reverted', async () => {
    const { replacement } = await edit(paid, { accountId: other });
    const back = await ok(h.alice.post(`/v1/transactions/${paid}/revert`));
    const { replacement: copy } = back.body as { replacement: { id: string } };
    expect(copy.id).not.toBe(replacement.id);
    expect(await paidBy()).toEqual([[due, copy.id]]);
    expect(await available()).toBe(80_000);
  });

  it('follows a transfer from the same account, and not an income', async () => {
    const moved = await ok(
      h.alice.post(`/v1/transactions/${paid}/edit`, {
        kind: 'transfer',
        fromAccountId: everyday,
        toAccountId: other,
        sent: eur(20_000),
      }),
    );
    const { replacement } = moved.body as { replacement: { id: string } };
    expect(await paidBy()).toEqual([[due, replacement.id]]);
    const earned = await ok(
      h.alice.post(`/v1/transactions/${replacement.id}/edit`, {
        kind: 'income',
        accountId: everyday,
        amount: eur(20_000),
        categoryId: await incomeCategory(),
      }),
    );
    expect(earned.body).toMatchObject({
      notices: [{ code: 'bill_payment_unlinked' }],
    });
    expect(await paidBy()).toEqual([]);
  });

  it('opens the due date when undone, and counts again when restored', async () => {
    await ok(h.alice.post(`/v1/transactions/${paid}/reverse`, {}));
    expect(await paidBy()).toEqual([]);
    expect((await bill()).nextDueOn).toBe(due);
    expect((await entry(paid)).billId).toBeNull();
    expect(await available()).toBe(80_000);
    expect(code(await unlink())).toBe('payment_not_found');

    const restored = await ok(h.alice.post(`/v1/transactions/${paid}/restore`));
    const copy = (restored.body as { id: string }).id;
    expect(await paidBy()).toEqual([[due, copy]]);
    expect(await available()).toBe(80_000);
  });

  it('does not take the due date back from a later payment', async () => {
    await ok(h.alice.post(`/v1/transactions/${paid}/reverse`, {}));
    const second = await log();
    await ok(link(second));
    await ok(h.alice.post(`/v1/transactions/${paid}/restore`));
    expect(await paidBy()).toEqual([[due, second]]);
  });

  it('lets an opened due date be skipped', async () => {
    await ok(h.alice.post(`/v1/transactions/${paid}/reverse`, {}));
    await ok(h.alice.post(`/v1/bills/${rent}/skips`, { dueOn: due }));
    await ok(h.alice.post(`/v1/transactions/${paid}/restore`));
    expect(await paidBy()).toEqual([]);
    expect((await bill()).skips.map((s) => s.dueOn)).toEqual([due]);
  });

  it('follows the entry when it is shared with people', async () => {
    const shared = await ok(
      h.alice.post(`/v1/ious/from/${paid}`, {
        people: [{ person: 'Sam', amount: eur(10_000) }],
      }),
    );
    const made = (shared.body as { transaction: { id: string } }).transaction;
    expect(await paidBy()).toEqual([[due, made.id]]);
    expect((await bill()).payments[0]?.paid).toEqual(eur(20_000));
    expect(await available()).toBe(80_000);
  });

  it('keeps the bill paid when the entry is refunded (ADR 0045)', async () => {
    await ok(h.alice.post('/v1/refunds', { purchaseId: paid }));
    expect(await paidBy()).toEqual([[due, paid]]);
    expect(await available()).toBe(100_000);
  });

  it('leaves an unlinked mark out of the bundle', async () => {
    await ok(h.alice.post(`/v1/transactions/${paid}/reverse`, {}));
    const bundle = await ok(h.alice.get('/v1/export?format=json'));
    expect(bundle.body).toMatchObject({ bills: [{ payments: [] }] });
  });
});

describe('a payment recorded with its mark', () => {
  it('can be unlinked without undoing the entry', async () => {
    const made = await ok(
      h.alice.post(`/v1/bills/${rent}/payments`, {
        dueOn: due,
        paid: eur(20_000),
      }),
    );
    const id = billSchema.parse(made.body).payments[0]?.transactionId ?? '';
    await ok(unlink('?keepEntry=true'));
    expect((await entry(id)).reversedById).toBeNull();
    expect(await available()).toBe(60_000);
    expect(await matches()).toEqual([]);
  });
});
