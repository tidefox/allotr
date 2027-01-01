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

// migrations/0036_bill_parts.sql against real SQLite, on a database that
// already has marks of every kind: linked, without an entry, lapsed (its
// entry undone), a skip and a turned-down suggestion.

let dir: string;
let sqlite: Database.Database;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'allotr-bill-parts-'));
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

const entry = (id: string, reverses: string | null = null) =>
  run(
    `INSERT INTO transactions
       (id, user_id, kind, occurred_on, created_at, source, reverses_id)
     VALUES (?, 'u', ?, '2026-01-02', ?, 'api', ?)`,
    id,
    reverses === null ? 'expense' : 'reversal',
    at,
    reverses,
  );

it('keeps every mark as it was and lets a due date be paid in parts', () => {
  const before = join(dir, 'migrations-0035');
  mkdirSync(before);
  for (const name of readdirSync(repoMigrations)) {
    if (name.endsWith('.sql') && name < '0036') {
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
    `INSERT INTO bills
       (id, user_id, name, amount_minor, currency, account_id, due_day,
        created_at, updated_at)
     VALUES ('b', 'u', 'Rent', 100, 'USD', 'a', 5, ?, ?)`,
    at,
    at,
  );
  for (const id of ['linked', 'undone', 'recorded']) entry(id);
  entry('undo', 'undone');
  const mark = (
    id: string,
    due: string,
    transaction: string | null,
    recorded = 0,
  ) =>
    run(
      `INSERT INTO bill_payments
         (id, user_id, bill_id, due_on, paid_on, transaction_id, created_at,
          recorded)
       VALUES (?, 'u', 'b', ?, '2026-01-02', ?, ?, ?)`,
      id,
      due,
      transaction,
      at,
      recorded,
    );
  mark('p1', '2026-01-05', 'linked');
  mark('p2', '2026-02-05', null);
  mark('p3', '2026-03-05', 'undone');
  mark('p4', '2026-04-05', 'recorded', 1);
  run(
    `INSERT INTO bill_skips
       (id, user_id, bill_id, due_on, skipped_on, created_at)
     VALUES ('s', 'u', 'b', '2026-05-05', '2026-01-02', ?)`,
    at,
  );
  run(
    `INSERT INTO bill_match_dismissals
       (user_id, bill_id, due_on, transaction_id, created_at)
     VALUES ('u', 'b', '2026-06-05', 'linked', ?)`,
    at,
  );
  const others = () => [
    all('SELECT * FROM bills'),
    all('SELECT * FROM transactions ORDER BY id'),
    all('SELECT * FROM bill_skips'),
    all('SELECT * FROM bill_match_dismissals'),
  ];
  const kept = others();
  const marks = all('SELECT * FROM bill_payments ORDER BY id') as object[];

  expect(migrate({ sqlite, migrationsDir: repoMigrations }).applied).toEqual([
    '0036_bill_parts',
    '0037_spread_spending',
    '0038_spread_choice',
    '0039_drop_postings_user_index',
  ]);
  expect(others()).toEqual(kept);
  expect(all('SELECT * FROM bill_payments ORDER BY id')).toEqual(
    marks.map((row) => ({
      ...row,
      amount_minor: null,
      currency: null,
      due_minor: null,
    })),
  );
  expect(all('PRAGMA foreign_key_check')).toEqual([]);
  expect(all('PRAGMA integrity_check')).toEqual([{ integrity_check: 'ok' }]);

  const part = (
    id: string,
    due: string,
    transaction: string | null,
    amount: number | null,
    {
      user = 'u',
      currency = 'USD',
    }: { user?: string; currency?: string | null } = {},
  ) =>
    run(
      `INSERT INTO bill_payments
         (id, user_id, bill_id, due_on, paid_on, transaction_id, created_at,
          amount_minor, currency)
       VALUES (?, ?, 'b', ?, '2026-01-02', ?, ?, ?, ?)`,
      id,
      user,
      due,
      transaction,
      at,
      amount,
      currency,
    );
  part('a1', '2026-07-05', 'linked', 40);
  part('a2', '2026-07-05', 'recorded', 60);
  // An entry counts once for a due date, and a due date has one whole mark.
  expect(() => part('a3', '2026-07-05', 'linked', 10)).toThrow(/UNIQUE/);
  expect(() =>
    part('a4', '2026-01-05', null, null, { currency: null }),
  ).toThrow(/UNIQUE/);
  // An amount is positive, has a currency and comes with its entry.
  expect(() => part('a5', '2026-08-05', 'linked', 0)).toThrow(/CHECK/);
  expect(() => part('a6', '2026-08-05', null, 10)).toThrow(/CHECK/);
  expect(() =>
    part('a7', '2026-08-05', 'linked', 10, { currency: null }),
  ).toThrow(/CHECK/);
  // Another user's bill or entry.
  expect(() =>
    part('a8', '2026-08-05', 'linked', 10, { user: 'other' }),
  ).toThrow(/FOREIGN KEY/);
  expect(() => part('a9', '2026-08-05', 'nothing', 10)).toThrow(/FOREIGN KEY/);
  run("DELETE FROM bills WHERE id = 'b'");
  expect(all('SELECT * FROM bill_payments')).toEqual([]);
});
