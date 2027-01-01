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

// migrations/0037_spread_spending.sql and 0038_spread_choice.sql against real
// SQLite, on databases that already have entries.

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

/** Applies the migrations before `next`, and adds an entry of 1.00 at home. */
function upTo(next: string) {
  const before = join(dir, `before-${next}`);
  mkdirSync(before);
  for (const name of readdirSync(repoMigrations)) {
    if (name.endsWith('.sql') && name < next) {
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
  return leg;
}

const postings = () =>
  sqlite.prepare('SELECT * FROM postings ORDER BY id').all() as object[];

it('adds the choice without changing what is recorded', () => {
  upTo('0037');
  const kept = postings();

  expect(migrate({ sqlite, migrationsDir: repoMigrations }).applied).toEqual([
    '0037_spread_spending',
    '0038_spread_choice',
    '0039_drop_postings_user_index',
  ]);
  expect(postings()).toEqual(
    kept.map((row) => ({ ...row, spread_choice: null })),
  );
  expect(sqlite.prepare('SELECT spread FROM categories').all()).toEqual([
    { spread: null },
    { spread: null },
  ]);

  run(`UPDATE categories SET spread = 1 WHERE id = 'home'`);
  expect(() =>
    run(`UPDATE categories SET spread = 1 WHERE id = 'pay'`),
  ).toThrow(/CHECK/);
});

it('keeps only what was chosen by hand, and postings stay append-only', () => {
  const leg = upTo('0038');
  run(
    `INSERT INTO categories
       (id, user_id, name, kind, spread, parent_id, created_at, updated_at)
     VALUES ('shop', 'u', 'shop', 'expense', 1, NULL, ?, ?),
            ('toys', 'u', 'toys', 'expense', NULL, 'shop', ?, ?)`,
    at,
    at,
    at,
    at,
  );
  const spread = (id: string, category: string, position: number) => {
    leg(id, category, position);
    // As that build wrote it.
    sqlite.exec('DROP TRIGGER postings_no_update');
    run('UPDATE postings SET spread = 1 WHERE id = ?', id);
    sqlite.exec(`CREATE TRIGGER postings_no_update BEFORE UPDATE ON postings
      BEGIN SELECT RAISE(ABORT, 'postings are append-only'); END`);
  };
  spread('by-category', 'shop', 2);
  spread('by-parent', 'toys', 3);
  spread('by-hand', 'home', 4);

  migrate({ sqlite, migrationsDir: repoMigrations });
  expect(
    sqlite.prepare('SELECT id, spread_choice FROM postings ORDER BY id').all(),
  ).toEqual([
    { id: 'by-category', spread_choice: null },
    { id: 'by-hand', spread_choice: 1 },
    { id: 'by-parent', spread_choice: null },
    { id: 'cash', spread_choice: null },
    { id: 'line', spread_choice: null },
  ]);
  expect(() => run('UPDATE postings SET position = 9')).toThrow(/append-only/);
});
