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

// migrations/0034_recurring.sql against real SQLite, on a database that
// already has accounts and reminders.

let dir: string;
let sqlite: Database.Database;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'allotr-recurring-'));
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

const reminder = (id: string, kind: string) =>
  run(
    `INSERT INTO reminders
       (id, user_id, kind, dedupe_key, title, body, url, created_at, read_at)
     VALUES (?, 'u', ?, ?, 'Rent', 'Body', '/budget#bills', ?, ?)`,
    id,
    kind,
    id,
    at,
    id === 'read' ? at : null,
  );

const template = (over: Record<string, unknown> = {}) => {
  const row = {
    id: 'r',
    user_id: 'u',
    kind: 'transfer',
    mode: 'remind',
    account_id: 'a',
    to_account_id: 'b',
    amount_minor: 500,
    currency: 'USD',
    schedule: '[{"unit":"month","every":1,"day":1}]',
    since: '2026-01-01',
    auto_from: '2026-01-01',
    created_at: at,
    updated_at: at,
    ...over,
  };
  run(
    `INSERT INTO recurring (${Object.keys(row).join(', ')})
     VALUES (${Object.keys(row)
       .map(() => '?')
       .join(', ')})`,
    ...Object.values(row),
  );
};

it('keeps reminders and adds the recurring tables', () => {
  const before = join(dir, 'migrations-0033');
  mkdirSync(before);
  for (const name of readdirSync(repoMigrations)) {
    if (name.endsWith('.sql') && name < '0034') {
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
  for (const id of ['a', 'b']) {
    run(
      `INSERT INTO accounts
         (id, user_id, name, kind, budget_group, currency, created_at, updated_at)
       VALUES (?, 'u', ?, 'asset', 'on', 'USD', ?, ?)`,
      id,
      id,
      at,
      at,
    );
  }
  reminder('read', 'bill_due');
  reminder('unread', 'weekly_review');
  const kept = all('SELECT * FROM reminders ORDER BY id');

  expect(migrate({ sqlite, migrationsDir: repoMigrations }).applied).toEqual([
    '0034_recurring',
    '0035_statement_import',
    '0036_bill_parts',
    '0037_spread_spending',
    '0038_spread_choice',
    '0039_drop_postings_user_index',
  ]);
  expect(all('SELECT * FROM reminders ORDER BY id')).toEqual(kept);
  expect(() => {
    reminder('new', 'recurring_due');
  }).not.toThrow();
  expect(() => {
    reminder('bad', 'nonsense');
  }).toThrow(/CHECK/);

  template();
  // Another user's account, a transfer without a destination, an income
  // without a category.
  expect(() => {
    template({ id: 'x', user_id: 'other' });
  }).toThrow(/FOREIGN KEY/);
  expect(() => {
    template({ id: 'y', to_account_id: null });
  }).toThrow(/CHECK/);
  expect(() => {
    template({ id: 'z', kind: 'income', to_account_id: null });
  }).toThrow(/CHECK/);
  const date = (outcome: string, entry: string | null) =>
    run(
      `INSERT INTO recurring_dates
         (user_id, recurring_id, due_on, outcome, transaction_id, created_at)
       VALUES ('u', 'r', '2026-02-01', ?, ?, ?)`,
      outcome,
      entry,
      at,
    );
  expect(() => date('logged', null)).toThrow(/CHECK/);
  expect(() => date('logged', 'nowhere')).toThrow(/FOREIGN KEY/);
  date('skipped', null);
  run(`DELETE FROM recurring WHERE id = 'r'`);
  expect(all('SELECT * FROM recurring_dates')).toEqual([]);
});
