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

// migrations/0039_drop_postings_user_index.sql against real SQLite, on a
// database that already has postings.

let dir: string;
let sqlite: Database.Database;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'allotr-postings-index-'));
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

const ofEachEntry = `SELECT t.id FROM transactions t WHERE EXISTS (
  SELECT 1 FROM postings WHERE postings.transaction_id = t.id
    AND postings.user_id = 'u') ORDER BY t.id`;

const plan = () =>
  (all(`EXPLAIN QUERY PLAN ${ofEachEntry}`) as { detail: string }[])
    .map((step) => step.detail)
    .join('\n');

it("finds an entry's postings by the entry, and keeps them all", () => {
  const before = join(dir, 'migrations-0038');
  mkdirSync(before);
  for (const name of readdirSync(repoMigrations)) {
    if (name.endsWith('.sql') && name < '0039') {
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
  for (const id of ['one', 'two']) {
    run(
      `INSERT INTO transactions (id, user_id, kind, occurred_on, source, created_at)
       VALUES (?, 'u', 'expense', '2026-01-05', 'api', ?)`,
      id,
      at,
    );
    run(
      `INSERT INTO postings
         (id, user_id, transaction_id, account_id, amount_minor, currency, position)
       VALUES (?, 'u', ?, 'a', -500, 'USD', 0)`,
      `${id}-p`,
      id,
    );
  }
  const postings = all('SELECT * FROM postings ORDER BY id');
  const entries = all(ofEachEntry);
  expect(plan()).toContain('postings_user_id_idx');

  expect(migrate({ sqlite, migrationsDir: repoMigrations }).applied).toContain(
    '0039_drop_postings_user_index',
  );

  expect(plan()).toContain('(transaction_id=?)');
  expect(all('SELECT * FROM postings ORDER BY id')).toEqual(postings);
  expect(all(ofEachEntry)).toEqual(entries);
  expect(all('PRAGMA foreign_key_check')).toEqual([]);
  // The ledger still goes with its user.
  run("DELETE FROM users WHERE id = 'u'");
  expect(all('SELECT id FROM postings')).toEqual([]);
});
