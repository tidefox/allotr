import type { Database } from 'sql.js';
import { expect, it } from 'vitest';
import { createKysely } from './db/database.ts';
import { createTestApp } from './testing/app.ts';
import { createTestSqlite, insertUser } from './testing/database.ts';
import { createClient } from './testing/http-client.ts';

// A subquery that runs once for each row of a statement must find its rows by
// what ties them to that row. With one local user, an index on `user_id` alone
// names every row, and one on `account_id` nearly every posting, so either
// makes the statement quadratic in the ledger. The plans are read from SQLite,
// so no timing is involved.

const now = new Date('2026-06-15T12:00:00.000Z');
const usd = (amountMinor: number) => ({ amountMinor, currency: 'USD' });

type Step = { id: number; parent: number; detail: string };

/** The steps a correlated subquery takes that visit most of the ledger. */
function unboundedSteps(sqlite: Database, sql: string): string[] {
  const plan = sqlite.prepare(`EXPLAIN QUERY PLAN ${sql}`);
  const steps: Step[] = [];
  while (plan.step()) steps.push(plan.getAsObject() as unknown as Step);
  plan.free();
  const byId = new Map(steps.map((step) => [step.id, step]));
  // A list subquery is built once, even inside a correlated one.
  const perRow = (step: Step): boolean => {
    const parent = byId.get(step.parent);
    if (parent === undefined) return false;
    if (parent.detail.startsWith('CORRELATED')) return true;
    return parent.detail.startsWith('LIST SUBQUERY') ? false : perRow(parent);
  };
  return steps
    .filter(
      (step) =>
        /^SCAN |\((user_id|account_id)=\?\)$/.test(step.detail) && perRow(step),
    )
    .map((step) => step.detail);
}

it('looks nothing up by user or account alone for each row of a statement', async () => {
  const sqlite = createTestSqlite();
  const statements = new Set<string>();
  const prepare = sqlite.prepare.bind(sqlite);
  sqlite.prepare = (sql, params) => {
    statements.add(sql);
    return prepare(sql, params);
  };
  const db = createKysely(sqlite);
  await insertUser(db, 'a');
  const client = createClient(createTestApp(db, { now: () => now }), 'a');
  const ok = async <T>(request: ReturnType<typeof client.get>): Promise<T> => {
    const response = await request;
    expect(response.status).toBeLessThan(300);
    return response.body as T;
  };

  const open = async (name: string) =>
    (
      await ok<{ id: string }>(
        client.post('/v1/accounts', {
          name,
          currency: 'USD',
          openingBalance: usd(100_000),
          openedOn: '2026-06-01',
        }),
      )
    ).id;
  const everyday = await open('Everyday');
  const other = await open('Other');
  const { categories } = await ok<{
    categories: { id: string; kind: string }[];
  }>(client.get('/v1/categories'));
  const category = categories.find((c) => c.kind === 'expense')?.id;
  const tag = await ok<{ id: string }>(
    client.post('/v1/tags', { name: 'example' }),
  );
  const body = {
    kind: 'expense',
    accountId: everyday,
    amount: usd(500),
    categoryId: category,
    occurredOn: '2026-06-10',
    note: 'Example',
    payee: 'Example shop',
    tagIds: [tag.id],
  };
  const entry = await ok<{ id: string }>(client.post('/v1/transactions', body));
  await ok(
    client.post('/v1/transactions', {
      kind: 'transfer',
      fromAccountId: everyday,
      toAccountId: other,
      sent: usd(100),
      occurredOn: '2026-06-11',
    }),
  );
  const { replacement: edited } = await ok<{ replacement: { id: string } }>(
    client.post(`/v1/transactions/${entry.id}/edit`, {
      ...body,
      amount: usd(600),
    }),
  );
  await ok(client.post(`/v1/transactions/${edited.id}/reverse`));
  await ok(client.post(`/v1/transactions/${edited.id}/restore`));

  const filters = [
    '',
    'type=expense&undone=hide',
    'type=income',
    'type=transfer',
    `accountId=${everyday}`,
    `categoryId=${category ?? ''}`,
    `tagId=${tag.id}`,
    'q=Example',
    'payee=Example%20shop',
    'from=2026-06-01&to=2026-06-30',
    'sort=amount-desc',
    'group=day',
    'type=expense&group=category',
  ];
  for (const filter of filters)
    await ok(client.get(`/v1/transactions?limit=100&${filter}`));
  for (const path of [
    '/v1/today',
    '/v1/cycles',
    '/v1/bills',
    '/v1/bills/matches',
    '/v1/budgets',
    '/v1/ious',
    '/v1/payees',
    '/v1/reports/calendar?month=2026-06',
    '/v1/export?format=json',
  ])
    await ok(client.get(path));

  const found = [...statements]
    .filter((sql) => /^\s*(select|with|insert|update|delete)\b/i.test(sql))
    .flatMap((sql) =>
      unboundedSteps(sqlite, sql).map((step) => `${step} in ${sql}`),
    );
  expect(found).toEqual([]);
});
