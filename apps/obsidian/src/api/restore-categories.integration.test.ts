import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { TestClient } from './testing/http-client.ts';
import { startWithTwoUsers, type TwoUsers } from './testing/users.ts';

// A restore gives back the categories the ledger had: starter categories
// that were merged away, deleted or renamed stay gone, and the ones that
// were changed keep their changes. Names and amounts are made up.

interface Category {
  id: string;
  name: string;
  kind: string;
  parentId: string | null;
  isPaycheck: boolean;
  incomeClass: string;
  colour: string | null;
  icon: string | null;
}

const now = () => new Date('2026-03-10T12:00:00.000Z');

let h: TwoUsers;
beforeEach(async () => {
  h = await startWithTwoUsers({ now });
});
afterEach(async () => {
  await h.close();
});

async function categories(client: TestClient): Promise<Category[]> {
  const { body } = await client.get('/v1/categories');
  return (body as { categories: Category[] }).categories;
}

async function idOf(client: TestClient, name: string): Promise<string> {
  const found = (await categories(client)).find((c) => c.name === name);
  if (found === undefined) throw new Error(`no category ${name}`);
  return found.id;
}

/** Without ids and order, which a bundle does not carry. */
async function listed(client: TestClient) {
  const all = await categories(client);
  return all
    .map(({ name, kind, parentId, isPaycheck, incomeClass, colour, icon }) => ({
      name,
      kind,
      parent: all.find((c) => c.id === parentId)?.name ?? null,
      isPaycheck,
      incomeClass,
      colour,
      icon,
    }))
    .sort((a, b) =>
      `${a.parent ?? ''}/${a.name}/${a.kind}`.localeCompare(
        `${b.parent ?? ''}/${b.name}/${b.kind}`,
      ),
    );
}

async function change(name: string, body: object) {
  const id = await idOf(h.alice, name);
  const response = await h.alice.patch(`/v1/categories/${id}`, body);
  expect(response.status, JSON.stringify(response.body)).toBe(200);
}

async function remove(name: string, into?: string) {
  const id = await idOf(h.alice, name);
  const query =
    into === undefined ? '' : `?mergeInto=${await idOf(h.alice, into)}`;
  const response = await h.alice.delete(`/v1/categories/${id}${query}`);
  expect(response.status, JSON.stringify(response.body)).toBe(204);
}

async function restore() {
  const exported = await h.alice.get('/v1/export?format=json');
  expect(exported.status).toBe(200);
  const response = await h.bob.post(
    '/v1/import?categories=replace',
    exported.body,
  );
  expect(response.status, JSON.stringify(response.body)).toBe(201);
}

describe('restoring the categories of an export', () => {
  it('leaves out starters that were merged, deleted or renamed', async () => {
    await remove('Transport', 'Other');
    await remove('Tax refund');
    await change('Fun', { name: 'Leisure' });
    await restore();
    const names = (await categories(h.bob)).map((c) => c.name);
    expect(names).not.toContain('Transport');
    expect(names).not.toContain('Tax refund');
    expect(names).not.toContain('Fun');
    expect(await listed(h.bob)).toEqual(await listed(h.alice));
  });

  it('keeps a changed look, income class and place', async () => {
    await change('Health', { colour: 'series-1', icon: 'house' });
    await change('Shopping', { colour: null, icon: null });
    await change('Interest', { incomeClass: 'earned' });
    await change('Groceries', { parentId: null });
    await change('Eating out', { parentId: await idOf(h.alice, 'Shopping') });
    await restore();
    expect(await listed(h.bob)).toEqual(await listed(h.alice));
  });

  it('takes a starter name that now means another kind', async () => {
    await remove('Gifts');
    const made = await h.alice.post('/v1/categories', {
      name: 'Gifts',
      kind: 'expense',
    });
    expect(made.status).toBe(201);
    await restore();
    expect(await listed(h.bob)).toEqual(await listed(h.alice));
  });
});

const small = {
  format: 'allotr.bundle',
  version: 1,
  accounts: [
    {
      name: 'Wallet',
      currency: 'EUR',
      openingBalance: { amountMinor: 1000, currency: 'EUR' },
    },
  ],
  transactions: [
    {
      kind: 'expense',
      account: 'Wallet',
      amount: { amountMinor: 200, currency: 'EUR' },
      category: 'Food/Groceries',
      occurredOn: '2026-03-02',
    },
  ],
};

describe('replacing the categories with a short bundle', () => {
  it('keeps starters that the bundle uses without listing them', async () => {
    const response = await h.bob.post('/v1/import?categories=replace', {
      ...small,
      categories: [{ name: 'Travel', kind: 'expense', isPaycheck: false }],
    });
    expect(response.status, JSON.stringify(response.body)).toBe(201);
    expect((await categories(h.bob)).map((c) => c.name).sort()).toEqual([
      'Food',
      'Groceries',
      'Travel',
    ]);
  });

  it('keeps every starter when the bundle lists no category', async () => {
    const before = await listed(h.bob);
    const response = await h.bob.post('/v1/import?categories=replace', small);
    expect(response.status, JSON.stringify(response.body)).toBe(201);
    expect(await listed(h.bob)).toEqual(before);
  });

  it('adds a list written by hand to the starters', async () => {
    const before = (await categories(h.bob)).length;
    const response = await h.bob.post('/v1/import?categories=replace', {
      ...small,
      categories: [{ name: 'Travel', kind: 'expense' }],
    });
    expect(response.status, JSON.stringify(response.body)).toBe(201);
    expect((await categories(h.bob)).length).toBe(before + 1);
  });

  it('adds to the starters unless asked to replace them', async () => {
    const before = (await categories(h.bob)).length;
    const response = await h.bob.post('/v1/import', {
      ...small,
      categories: [{ name: 'Travel', kind: 'expense', isPaycheck: false }],
    });
    expect(response.status, JSON.stringify(response.body)).toBe(201);
    expect((await categories(h.bob)).length).toBe(before + 1);
  });
});
