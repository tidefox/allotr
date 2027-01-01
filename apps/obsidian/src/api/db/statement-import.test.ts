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

// migrations/0035_statement_import.sql against real SQLite, on a database
// that already has an account and an entry.

let dir: string;
let sqlite: Database.Database;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'allotr-statements-'));
  sqlite = openSqlite(join(dir, 'allotr.db'));
});

afterEach(() => {
  sqlite.close();
  rmSync(dir, { recursive: true, force: true });
});

const at = '2026-01-01T00:00:00.000Z';
const run = (sql: string, ...values: unknown[]) =>
  sqlite.prepare(sql).run(...values);
const all = (sql: string) => sqlite.prepare(sql).all();

it('adds the statement tables and leaves the ledger as it was', () => {
  const before = join(dir, 'migrations-0034');
  mkdirSync(before);
  for (const name of readdirSync(repoMigrations)) {
    if (name.endsWith('.sql') && name < '0035') {
      copyFileSync(join(repoMigrations, name), join(before, name));
    }
  }
  migrate({ sqlite, migrationsDir: before });
  for (const user of ['u', 'other']) {
    run(
      `INSERT INTO users (id, name, email, ledger_id, created_at, updated_at)
       VALUES (?, 'Sam', ?, ?, ?, ?)`,
      user,
      `${user}@example.test`,
      user,
      at,
      at,
    );
  }
  run(
    `INSERT INTO accounts
       (id, user_id, name, kind, budget_group, currency, created_at, updated_at)
     VALUES ('a', 'u', 'Everyday', 'asset', 'on', 'USD', ?, ?)`,
    at,
    at,
  );
  run(
    `INSERT INTO transactions
       (id, user_id, kind, occurred_on, created_at, source)
     VALUES ('t', 'u', 'transfer', '2026-01-02', ?, 'api')`,
    at,
  );
  const ledger = () => [
    all('SELECT * FROM accounts'),
    all('SELECT * FROM transactions'),
  ];
  const kept = ledger();

  expect(migrate({ sqlite, migrationsDir: repoMigrations }).applied).toEqual([
    '0035_statement_import',
    '0036_bill_parts',
    '0037_spread_spending',
    '0038_spread_choice',
    '0039_drop_postings_user_index',
  ]);
  expect(ledger()).toEqual(kept);

  const key = (user: string, entry: string | null, kind = 'bank', k = 'A1') =>
    run(
      `INSERT INTO statement_keys
         (user_id, account_id, kind, key, transaction_id, row_date)
       VALUES (?, 'a', ?, ?, ?, '2026-01-02')`,
      user,
      kind,
      k,
      entry,
    );
  key('u', 't');
  key('u', null, 'print');
  expect(() => key('u', 't')).toThrow(/UNIQUE/);
  expect(() => key('u', 't', 'other', 'B')).toThrow(/CHECK/);
  // Another user's account or entry.
  expect(() => key('other', null, 'bank', 'C')).toThrow(/FOREIGN KEY/);
  expect(() => key('u', 'nothing', 'bank', 'D')).toThrow(/FOREIGN KEY/);
  expect(() =>
    run(
      `INSERT INTO statement_mappings
         (user_id, account_id, columns_key, mapping, updated_at)
       VALUES ('u', 'a', 'h:date', 'not json', ?)`,
      at,
    ),
  ).toThrow(/CHECK/);
});
