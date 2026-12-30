import { bundleSchema } from '@allotr/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { startWithTwoUsers, type TwoUsers } from './testing/users.ts';

// Merging a category ends its budget: the category counts as the one it was
// merged into, so the budget would count nothing, and an export would plan
// twice for one category, which an import refuses. The clock is 20 March
// 2026. Names and amounts are made up.

const usd = (amountMinor: number) => ({ amountMinor, currency: 'USD' });
const now = new Date('2026-03-20T12:00:00Z');
let h: TwoUsers;
let food = '';
let snacks = '';

type Named = { id: string; name: string };

const budgets = async () =>
  ((await h.alice.get('/v1/budgets')).body as { budgets: Named[] }).budgets;

beforeAll(async () => {
  h = await startWithTwoUsers({ now: () => now });
  const list = (await h.alice.get('/v1/categories')).body as {
    categories: Named[];
  };
  food = list.categories.find((c) => c.name === 'Food')?.id ?? '';
  const child = await h.alice.post('/v1/categories', {
    name: 'Snacks',
    parentId: food,
  });
  expect(child.status, JSON.stringify(child.body)).toBe(201);
  snacks = (child.body as Named).id;
  for (const [name, categoryId, amount] of [
    ['Meals', food, 30_000],
    ['Treats', snacks, 5_000],
  ] as const) {
    const made = await h.alice.post('/v1/budgets', {
      name,
      target: { kind: 'category', categoryId },
      amount: usd(amount),
    });
    expect(made.status, JSON.stringify(made.body)).toBeLessThan(300);
  }
});

afterAll(async () => {
  await h.close();
});

it('ends the budget of a merged category and keeps the target’s', async () => {
  expect((await budgets()).map((b) => b.name).sort()).toEqual([
    'Buffer',
    'Meals',
    'Treats',
  ]);
  const merged = await h.alice.delete(
    `/v1/categories/${snacks}?mergeInto=${food}`,
  );
  expect(merged.status).toBe(204);
  expect((await budgets()).map((b) => b.name).sort()).toEqual([
    'Buffer',
    'Meals',
  ]);
});

it('exports a ledger that imports back', async () => {
  const exported = (await h.alice.get('/v1/export?format=json')).body;
  const inUse = bundleSchema
    .parse(exported)
    .budgets.filter((b) => b.endedOn === undefined)
    .map((b) => b.name);
  expect(inUse.sort()).toEqual(['Buffer', 'Meals']);
  const imported = await h.bob.post('/v1/import', exported);
  expect(imported.status, JSON.stringify(imported.body)).toBe(201);
});
