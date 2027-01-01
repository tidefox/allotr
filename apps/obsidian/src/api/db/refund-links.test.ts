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

// migrations/0031_refund_links.sql against real SQLite, on a database that
// already has entries: they are kept, and links between them hold to one
// user and one live link per refund.

let dir: string;
let sqlite: Database.Database;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'allotr-refunds-'));
  sqlite = openSqlite(join(dir, 'allotr.db'));
});

afterEach(() => {
  sqlite.close();
  rmSync(dir, { recursive: true, force: true });
});

const at = '2026-01-01T00:00:00.000Z';

function seed(user: string, ledger: string): void {
  sqlite
    .prepare(
      `INSERT INTO users (id, name, email, ledger_id, created_at, updated_at)
       VALUES (?, 'Sam', ?, ?, ?, ?)`,
    )
    .run(user, `${user}@example.com`, ledger, at, at);
  for (const id of [`${user}-buy`, `${user}-back`]) {
    sqlite
      .prepare(
        `INSERT INTO transactions
           (id, user_id, kind, occurred_on, source, created_at)
         VALUES (?, ?, 'expense', '2026-01-02', 'api', ?)`,
      )
      .run(id, user, at);
  }
}

const link = (id: string, refund: string, purchase: string) => () =>
  sqlite
    .prepare(
      `INSERT INTO refund_links
         (id, user_id, refund_id, purchase_id, created_at)
       VALUES (?, 'u', ?, ?, ?)`,
    )
    .run(id, refund, purchase, at);

it('adds refund links beside the entries already there', () => {
  const before = join(dir, 'migrations-0030');
  mkdirSync(before);
  for (const name of readdirSync(repoMigrations)) {
    if (name.endsWith('.sql') && name < '0031') {
      copyFileSync(join(repoMigrations, name), join(before, name));
    }
  }
  migrate({ sqlite, migrationsDir: before });
  seed('u', 'l1');
  seed('v', 'l2');
  const entries = () =>
    sqlite.prepare('SELECT * FROM transactions ORDER BY id').all();
  const kept = entries();

  expect(migrate({ sqlite, migrationsDir: repoMigrations }).applied).toEqual([
    '0031_refund_links',
    '0032_bill_schedules',
    '0033_bill_matches',
    '0034_recurring',
    '0035_statement_import',
    '0036_bill_parts',
    '0037_spread_spending',
    '0038_spread_choice',
    '0039_drop_postings_user_index',
  ]);
  expect(entries()).toEqual(kept);

  link('one', 'u-back', 'u-buy')();
  expect(link('two', 'u-back', 'u-buy')).toThrow(/UNIQUE/);
  expect(link('self', 'u-buy', 'u-buy')).toThrow(/CHECK/);
  expect(link('theirs', 'u-buy', 'v-buy')).toThrow(/FOREIGN KEY/);
  // A removed link no longer blocks a new one.
  sqlite.prepare('UPDATE refund_links SET removed_at = ?').run(at);
  link('three', 'u-back', 'u-buy')();
});
