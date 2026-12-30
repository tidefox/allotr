import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startWithTwoUsers, type TwoUsers } from './testing/users.ts';

// Payees as records, apart from an entry's note, through the API against
// real SQLite and migrations. All names and amounts are made up.

const now = new Date('2026-03-15T12:00:00Z');
let h: TwoUsers;
let card: string;
let savings: string;
let groceries: string;
let fun: string;
let other: string;

const usd = (amountMinor: number) => ({ amountMinor, currency: 'USD' });

type Payee = {
  id: string;
  name: string;
  expenseCategoryId: string | null;
  incomeCategoryId: string | null;
  lastExpenseCategoryId: string | null;
  lastIncomeCategoryId: string | null;
  archived: boolean;
  inUse: boolean;
};
type Entry = {
  id: string;
  note: string | null;
  payee: { id: string; name: string } | null;
  categoryId: string | null;
};

async function ok<T>(
  request: Promise<{ status: number; body: unknown }>,
  status: number,
): Promise<T> {
  const response = await request;
  expect(response.status, JSON.stringify(response.body)).toBe(status);
  return response.body as T;
}

const spend = (extra: Record<string, unknown> = {}) => ({
  kind: 'expense',
  accountId: card,
  amount: usd(500),
  categoryId: groceries,
  occurredOn: '2026-03-10',
  ...extra,
});
const post = (extra: Record<string, unknown> = {}) =>
  ok<Entry>(h.alice.post('/v1/transactions', spend(extra)), 201);
const payees = async (query = '') =>
  (await ok<{ payees: Payee[] }>(h.alice.get(`/v1/payees${query}`), 200))
    .payees;
const payeeNamed = async (name: string) => {
  const found = (await payees('?includeArchived=true')).find(
    (p) => p.name === name,
  );
  if (found === undefined) throw new Error(`no payee ${name}`);
  return found;
};
const entry = (id: string) =>
  ok<Entry>(h.alice.get(`/v1/transactions/${id}`), 200);
const ids = async (query: string) =>
  (
    await ok<{ transactions: Entry[] }>(
      h.alice.get(`/v1/transactions?${query}`),
      200,
    )
  ).transactions.map((t) => t.id);
const report = () =>
  ok<{
    currencies: {
      payees: { payee: string; count: number; total: unknown }[];
      unnamed: { count: number } | null;
    }[];
  }>(h.alice.get('/v1/reports/payees?period=month&month=2026-03'), 200);

beforeAll(async () => {
  h = await startWithTwoUsers({ now: () => now });
  const account = async (name: string) =>
    (
      await ok<{ id: string }>(
        h.alice.post('/v1/accounts', {
          name,
          currency: 'USD',
          openingBalance: usd(100_000),
        }),
        201,
      )
    ).id;
  card = await account('Card');
  savings = await account('Rainy day');
  const { categories } = await ok<{
    categories: { id: string; name: string }[];
  }>(h.alice.get('/v1/categories'), 200);
  const id = (name: string) =>
    categories.find((c) => c.name === name)?.id ?? '';
  groceries = id('Groceries');
  fun = id('Fun');
  other = id('Other');
});

afterAll(async () => {
  await h.close();
});

describe('a note is not a payee', () => {
  it('keeps a note out of the payee report, filter and records', async () => {
    const noted = await post({ note: 'Withdrawal' });
    expect(noted.payee).toBeNull();
    expect(await payees()).toEqual([]);
    const [usdGroup] = (await report()).currencies;
    expect(usdGroup?.payees).toEqual([]);
    expect(usdGroup?.unnamed?.count).toBe(1);
    expect(await ids('payee=Withdrawal')).toEqual([]);
    expect(await ids('q=withdr')).toContain(noted.id);
  });
});

describe('payees on entries', () => {
  it('creates a payee from a new name and reuses other spellings', async () => {
    const first = await post({ payee: 'Corner  Shop', note: 'bread' });
    const second = await post({ payee: ' corner shop ' });
    expect(first.payee?.name).toBe('Corner Shop');
    expect(second.payee?.id).toBe(first.payee?.id);
    expect((await payees()).map((p) => p.name)).toEqual(['Corner Shop']);
    expect(await ids('payee=CORNER%20SHOP')).toEqual([second.id, first.id]);
    expect(await ids('q=corner')).toEqual([second.id, first.id]);
    const [group] = (await report()).currencies;
    expect(group?.payees).toEqual([
      {
        payeeId: first.payee?.id,
        payee: 'Corner Shop',
        count: 2,
        total: usd(1000),
      },
    ]);
  });

  it('refuses nothing but writes nothing for a refused entry', async () => {
    await ok(
      h.alice.post(
        '/v1/transactions',
        spend({ payee: 'Never stored', categoryId: 'nope' }),
      ),
      400,
    );
    expect((await payees()).map((p) => p.name)).not.toContain('Never stored');
  });

  it('gives a transfer no payee', async () => {
    const moved = await ok<Entry>(
      h.alice.post('/v1/transactions', {
        kind: 'transfer',
        fromAccountId: card,
        toAccountId: savings,
        sent: usd(100),
        payee: 'Ignored',
      }),
      201,
    );
    expect(moved.payee).toBeNull();
    expect((await payees()).map((p) => p.name)).not.toContain('Ignored');
  });

  it('keeps the payee through edit, delete, restore and revert', async () => {
    const made = await post({ payee: 'Bakery' });
    const edit = (id: string, extra: Record<string, unknown>) =>
      ok<{ replacement: Entry }>(
        h.alice.post(`/v1/transactions/${id}/edit`, spend(extra)),
        201,
      ).then((r) => r.replacement);
    const kept = await edit(made.id, { note: 'rolls' });
    expect(kept.payee).toEqual(made.payee);
    const cleared = await edit(kept.id, { payee: null });
    expect(cleared.payee).toBeNull();
    const reverted = await ok<{ replacement: Entry }>(
      h.alice.post(`/v1/transactions/${kept.id}/revert`),
      201,
    );
    expect(reverted.replacement.payee).toEqual(made.payee);
    await ok(
      h.alice.post(`/v1/transactions/${reverted.replacement.id}/reverse`, {}),
      201,
    );
    const restored = await ok<Entry>(
      h.alice.post(`/v1/transactions/${reverted.replacement.id}/restore`),
      201,
    );
    expect(restored.payee).toEqual(made.payee);
  });

  it('keeps the payee when an expense is shared with people', async () => {
    const made = await post({ payee: 'Noodle bar', note: 'lunch' });
    const shared = await ok<{ transaction: Entry }>(
      h.alice.post(`/v1/ious/from/${made.id}`, {
        people: [{ person: 'Robin', amount: usd(200) }],
      }),
      201,
    );
    expect(shared.transaction.payee).toEqual(made.payee);
  });

  it('gives a balance adjustment no payee', async () => {
    const adjusted = await ok<{ adjustment: Entry }>(
      h.alice.post(`/v1/accounts/${savings}/reconcile`, {
        balance: usd(90_000),
        on: '2026-03-15',
        adjust: true,
      }),
      200,
    );
    expect(adjusted.adjustment.payee).toBeNull();
    const refused = await h.alice.post(
      `/v1/transactions/${adjusted.adjustment.id}/edit`,
      {
        kind: 'expense',
        accountId: savings,
        amount: usd(10_100),
        payee: 'Bank',
      },
    );
    expect(refused.status).toBe(400);
  });
});

describe('managing payees', () => {
  it('offers a default category, else the last one used', async () => {
    await post({ payee: 'Cinema', categoryId: fun, occurredOn: '2026-03-11' });
    let cinema = await payeeNamed('Cinema');
    expect(cinema.expenseCategoryId).toBeNull();
    expect(cinema.lastExpenseCategoryId).toBe(fun);
    cinema = await ok<Payee>(
      h.alice.patch(`/v1/payees/${cinema.id}`, { expenseCategoryId: other }),
      200,
    );
    expect(cinema.expenseCategoryId).toBe(other);
    await ok(
      h.alice.patch(`/v1/payees/${cinema.id}`, { incomeCategoryId: other }),
      400,
    );
  });

  it('shows a rename on past entries without rewriting them', async () => {
    const past = await post({ payee: 'Old name' });
    const { id } = await payeeNamed('Old name');
    await ok(h.alice.patch(`/v1/payees/${id}`, { name: 'New name' }), 200);
    expect((await entry(past.id)).payee).toEqual({ id, name: 'New name' });
    await ok(h.alice.post('/v1/payees', { name: 'new  NAME' }), 409);
  });

  it('resolves a merge, keeping the old spelling as an alias', async () => {
    const a = await post({ payee: 'Cafe A' });
    const b = await post({ payee: 'Cafe B' });
    const from = await payeeNamed('Cafe A');
    const into = await payeeNamed('Cafe B');
    await ok(h.alice.delete(`/v1/payees/${from.id}?mergeInto=${into.id}`), 204);
    expect((await entry(a.id)).payee).toEqual({ id: into.id, name: 'Cafe B' });
    expect((await ids('payee=Cafe%20B')).sort()).toEqual([a.id, b.id].sort());
    expect((await post({ payee: 'cafe a' })).payee?.id).toBe(into.id);
    const renamed = await ok<Payee>(
      h.alice.patch(`/v1/payees/${into.id}`, { name: 'Cafe A' }),
      200,
    );
    expect(renamed.name).toBe('Cafe A');
    expect((await post({ payee: 'Cafe B' })).payee?.id).toBe(into.id);
  });

  it('deletes only an unused payee; a used one can be archived', async () => {
    await ok(h.alice.post('/v1/payees', { name: 'Unused' }), 201);
    const unused = await payeeNamed('Unused');
    expect(unused.inUse).toBe(false);
    await ok(h.alice.delete(`/v1/payees/${unused.id}`), 204);
    const used = await payeeNamed('Bakery');
    expect(used.inUse).toBe(true);
    await ok(h.alice.delete(`/v1/payees/${used.id}`), 409);
    await ok(h.alice.patch(`/v1/payees/${used.id}`, { archived: true }), 200);
    expect((await payees()).map((p) => p.name)).not.toContain('Bakery');
    await post({ payee: 'bakery' });
    expect((await payeeNamed('Bakery')).archived).toBe(false);
  });

  it("keeps one user's payees from another", async () => {
    const mine = await payeeNamed('Bakery');
    await ok(h.bob.patch(`/v1/payees/${mine.id}`, { name: 'x' }), 404);
    expect(
      (await ok<{ payees: Payee[] }>(h.bob.get('/v1/payees'), 200)).payees,
    ).toEqual([]);
  });

  it('lets a category that is only a payee default be deleted', async () => {
    const made = await ok<{ id: string }>(
      h.alice.post('/v1/categories', { name: 'Short lived', kind: 'expense' }),
      201,
    );
    await ok(
      h.alice.post('/v1/payees', {
        name: 'Florist',
        expenseCategoryId: made.id,
      }),
      201,
    );
    await ok(h.alice.delete(`/v1/categories/${made.id}`), 204);
    expect((await payeeNamed('Florist')).expenseCategoryId).toBeNull();
  });
});

describe('export and import', () => {
  it('round-trips payees', async () => {
    const bundle = await ok<{
      payees: { name: string }[];
      transactions: { payee?: string }[];
    }>(h.alice.get('/v1/export?format=json'), 200);
    expect(bundle.payees.map((p) => p.name)).toContain('Corner Shop');
    await ok(h.bob.post('/v1/import', bundle), 201);
    const again = await ok<typeof bundle>(
      h.bob.get('/v1/export?format=json'),
      200,
    );
    expect(again.payees).toEqual(bundle.payees);
    expect(again.transactions.map((t) => t.payee)).toEqual(
      bundle.transactions.map((t) => t.payee),
    );
  });

  it('writes the payee in CSV and Beancount, with the note apart', async () => {
    await post({ amount: usd(777), payee: 'Ledger "Books"', note: 'atlas' });
    const text = (format: string) =>
      ok<string>(h.alice.get(`/v1/export?format=${format}`), 200);
    const [header, ...rows] = (await text('csv')).trimEnd().split('\r\n');
    expect(header?.endsWith(',payee')).toBe(true);
    const row = rows.find((line) => line.includes(',atlas,'));
    expect(row?.endsWith(',"Ledger ""Books"""')).toBe(true);
    expect(await text('beancount')).toContain('* "Ledger \\"Books\\"" "atlas"');
  });

  it('imports a bundle written before payees', async () => {
    const bundle = await ok<{
      payees?: unknown;
      transactions: { payee?: string }[];
    }>(h.alice.get('/v1/export?format=json'), 200);
    delete bundle.payees;
    for (const made of bundle.transactions) delete made.payee;
    const fresh = await startWithTwoUsers({ now: () => now });
    try {
      await ok(fresh.alice.post('/v1/import', bundle), 201);
      const again = await ok<typeof bundle>(
        fresh.alice.get('/v1/export?format=json'),
        200,
      );
      expect(again).not.toHaveProperty('payees');
      expect(again.transactions).toHaveLength(bundle.transactions.length);
    } finally {
      await fresh.close();
    }
  });
});
