import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type Database from 'better-sqlite3';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { repoMigrations } from '../testing/database.ts';
import { migrate, openSqlite } from '../testing/node-sqlite.ts';

// migrations/0037_spread_spending.sql against real SQLite, on a database
// that already has an entry: it counts against its day as before.

let dir: string;
let sqlite: Database.Database;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'allotr-spread-'));
  sqlite = openSqlite(join(dir, 'allotr.db'));
});

afterEach(() => {
  sqlite.close();
  rmSync(dir, { recursive: true, force: true });
});

const at = '2026-01-01T00:00:00.000Z';
const run = (sql: string, ...values: unknown[]) =>
  sqlite.prepare(sql).run(...values);

it('adds the choice without changing what is recorded', () => {
  const before = join(dir, 'migrations-0036');
  mkdirSync(before);
  for (const name of readdirSync(repoMigrations)) {
    if (name.endsWith('.sql') && name < '0037') {
      copyFileSync(join(repoMigrations, name), join(before, name));
    }
  }
  migrate({ sqlite, migrationsDir: before });
  run(
    `INSERT INTO users (id, name, email, ledger_id, created_at, updated_at)
     VALUES ('u', 'Sam', 'sam@example.test', 'l', ?, ?)`,
    at,
    at,
  );
  run(
    `INSERT INTO accounts
       (id, user_id, name, kind, budget_group, currency, created_at, updated_at)
     VALUES ('a', 'u', 'Everyday', 'asset', 'on', 'USD', ?, ?)`,
    at,
    at,
  );
  for (const [id, kind] of [
    ['home', 'expense'],
    ['pay', 'income'],
  ]) {
    run(
      `INSERT INTO categories (id, user_id, name, kind, created_at, updated_at)
       VALUES (?, 'u', ?, ?, ?, ?)`,
      id,
      id,
      kind,
      at,
      at,
    );
  }
  run(
    `INSERT INTO transactions
       (id, user_id, kind, occurred_on, created_at, source)
     VALUES ('t', 'u', 'expense', '2026-01-02', ?, 'api')`,
    at,
  );
  const leg = (id: string, category: string | null, position: number) =>
    run(
      `INSERT INTO postings
         (id, user_id, transaction_id, account_id, amount_minor, currency,
          category_id, position)
       VALUES (?, 'u', 't', 'a', 100, 'USD', ?, ?)`,
      id,
      category,
      position,
    );
  leg('cash', null, 0);
  leg('line', 'home', 1);
  const postings = () =>
    sqlite.prepare('SELECT * FROM postings ORDER BY id').all() as object[];
  const kept = postings();

  expect(migrate({ sqlite, migrationsDir: repoMigrations }).applied).toEqual([
    '0037_spread_spending',
  ]);
  expect(postings()).toEqual(kept.map((row) => ({ ...row, spread: 0 })));
  expect(sqlite.prepare('SELECT spread FROM categories').all()).toEqual([
    { spread: null },
    { spread: null },
  ]);

  run(`UPDATE categories SET spread = 1 WHERE id = 'home'`);
  expect(() =>
    run(`UPDATE categories SET spread = 1 WHERE id = 'pay'`),
  ).toThrow(/CHECK/);
});
