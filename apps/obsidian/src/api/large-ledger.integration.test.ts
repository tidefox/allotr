import { insertAccount, recordTransaction } from '@allotr/store';
import { money } from '@allotr/shared';
import { expect, it } from 'vitest';
import { createTestApp, TEST_USER_HEADER } from './testing/app.ts';
import { createTestSqlite, insertUser } from './testing/database.ts';
import { createKysely } from './db/database.ts';

// SQLite takes 32,766 values in one statement. The vault backup is the JSON
// export, so a query that names every entry would end the backups there.
const ENTRIES = 33_000;
const now = new Date('2026-06-15T12:00:00.000Z');

it('exports a ledger with more entries than one statement can name', async () => {
  const sqlite = createTestSqlite();
  const db = createKysely(sqlite);
  await insertUser(db, 'a');
  const category = await db
    .selectFrom('categories')
    .select('id')
    .where('user_id', '=', 'a')
    .where('kind', '=', 'expense')
    .executeTakeFirstOrThrow();
  await db.transaction().execute(async (trx) => {
    const accountId = await insertAccount(
      trx,
      'a',
      {
        name: 'Checking',
        kind: 'asset',
        currency: 'EUR',
        budgetGroup: 'on',
        openingBalance: money(500_000, 'EUR'),
        openedOn: '2026-01-01',
      } as never,
      now,
      'import',
    );
    await recordTransaction(
      trx,
      'a',
      {
        kind: 'expense',
        accountId,
        amount: money(100, 'EUR'),
        categoryId: category.id,
        occurredOn: '2026-06-01',
        note: 'Template',
      } as never,
      'import',
      now,
    );
  });
  // Copies of that entry, made in SQL: recording each one would take a minute.
  const copy = (table: string, entry: string, replaced: string[]) => {
    const columns = (
      sqlite.exec(`PRAGMA table_info(${table})`)[0]?.values ?? []
    ).map((row) => String(row[1]));
    const values = columns.map((name) =>
      replaced.includes(name) ? `t.${name} || '-' || n.i` : `t.${name}`,
    );
    sqlite.run(
      `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${String(ENTRIES)})
       INSERT INTO ${table} (${columns.join()})
       SELECT ${values.join()} FROM ${table} t, n
       WHERE t.${entry} = (SELECT id FROM transactions WHERE note = 'Template' ORDER BY rowid LIMIT 1)`,
    );
  };
  copy('transactions', 'id', ['id']);
  copy('postings', 'transaction_id', ['id', 'transaction_id']);

  const app = createTestApp(db, { now: () => now });
  const get = (format: string) =>
    app.request(`/v1/export?format=${format}`, {
      headers: { [TEST_USER_HEADER]: 'a' },
    });
  const json = await get('json');
  expect(json.status).toBe(200);
  const bundle = (await json.json()) as { transactions: unknown[] };
  expect(bundle.transactions.length).toBeGreaterThan(ENTRIES);
  for (const format of ['csv', 'beancount'])
    expect((await get(format)).status).toBe(200);
}, 60_000);
