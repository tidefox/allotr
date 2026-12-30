import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { repoMigrations } from '../testing/database.ts';
import { migrate, openSqlite } from '../testing/node-sqlite.ts';
import type Database from 'better-sqlite3';

// migrations/0027_end_merged_budgets.sql against real SQLite, on a database
// where a category was merged while its budget was in use.

const at = '2026-01-01T00:00:00.000Z';
const mergedAt = '2026-02-10T08:00:00.000Z';

let dir: string;
let sqlite: Database.Database;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'allotr-merged-budgets-'));
  sqlite = openSqlite(join(dir, 'allotr.db'));
});

afterEach(() => {
  sqlite.close();
  rmSync(dir, { recursive: true, force: true });
});

it('ends budgets left on merged categories and no others', () => {
  const before = join(dir, 'migrations-0026');
  mkdirSync(before);
  for (const name of readdirSync(repoMigrations)) {
    if (name.endsWith('.sql') && name < '0027') {
      copyFileSync(join(repoMigrations, name), join(before, name));
    }
  }
  migrate({ sqlite, migrationsDir: before });
  sqlite
    .prepare(
      `INSERT INTO users (id, name, email, ledger_id, created_at, updated_at)
       VALUES ('u1', 'u1', 'u1@example.test', 'l1', ?, ?)`,
    )
    .run(at, at);
  const category = sqlite.prepare(
    `INSERT INTO categories
       (id, user_id, name, kind, merged_into_id, created_at, updated_at)
     VALUES (?, 'u1', ?, 'expense', ?, ?, ?)`,
  );
  category.run('food', 'Food', null, at, at);
  category.run('snacks', 'Snacks', 'food', at, mergedAt);
  category.run('drinks', 'Drinks', 'food', at, mergedAt);
  const budget = sqlite.prepare(
    `INSERT INTO budgets
       (id, user_id, name, kind, category_id, mode, leftover,
        started_on, ended_on, created_at, updated_at)
     VALUES (?, 'u1', ?, 'category', ?, 'daily', 'free', '2026-01-01', ?, ?, ?)`,
  );
  budget.run('b-food', 'Meals', 'food', null, at, at);
  budget.run('b-snacks', 'Treats', 'snacks', null, at, at);
  budget.run('b-drinks', 'Drinks', 'drinks', '2026-01-31', at, at);

  expect(migrate({ sqlite, migrationsDir: repoMigrations }).applied).toContain(
    '0027_end_merged_budgets',
  );
  expect(
    sqlite
      .prepare(
        "SELECT id, ended_on FROM budgets WHERE kind = 'category' ORDER BY id",
      )
      .raw()
      .all(),
  ).toEqual([
    ['b-drinks', '2026-01-31'],
    ['b-food', null],
    ['b-snacks', '2026-02-10'],
  ]);
});
