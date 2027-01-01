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

// migrations/0032_bill_schedules.sql against real SQLite, on a database that
// already has a bill with a payment and a skip: all are kept, and the bill
// stays every month on its due day.

let dir: string;
let sqlite: Database.Database;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'allotr-schedules-'));
  sqlite = openSqlite(join(dir, 'allotr.db'));
});

afterEach(() => {
  sqlite.close();
  rmSync(dir, { recursive: true, force: true });
});

const at = '2026-01-01T00:00:00.000Z';

it('adds the schedule without touching bills, payments or skips', () => {
  const before = join(dir, 'migrations-0031');
  mkdirSync(before);
  for (const name of readdirSync(repoMigrations)) {
    if (name.endsWith('.sql') && name < '0032') {
      copyFileSync(join(repoMigrations, name), join(before, name));
    }
  }
  migrate({ sqlite, migrationsDir: before });
  const run = (sql: string) => sqlite.prepare(sql).run();
  run(`INSERT INTO users (id, name, email, ledger_id, created_at, updated_at)
       VALUES ('u', 'Sam', 'sam@example.test', 'l', '${at}', '${at}')`);
  run(`INSERT INTO accounts
         (id, user_id, name, kind, budget_group, currency, created_at, updated_at)
       VALUES ('a', 'u', 'Everyday', 'asset', 'on', 'USD', '${at}', '${at}')`);
  run(`INSERT INTO bills
         (id, user_id, name, amount_minor, currency, account_id, due_day,
          carry_from, created_at, updated_at)
       VALUES ('b', 'u', 'Rent', 90000, 'USD', 'a', 31, '2026-01-01',
               '${at}', '${at}')`);
  run(`INSERT INTO bill_payments
         (id, user_id, bill_id, due_on, paid_on, created_at)
       VALUES ('p', 'u', 'b', '2026-01-31', '2026-01-30', '${at}')`);
  run(`INSERT INTO bill_skips
         (id, user_id, bill_id, due_on, skipped_on, created_at)
       VALUES ('s', 'u', 'b', '2026-02-28', '2026-02-01', '${at}')`);
  const rows = (table: string) =>
    sqlite.prepare(`SELECT * FROM ${table}`).all();
  const [bills, payments, skips] = [
    rows('bills'),
    rows('bill_payments'),
    rows('bill_skips'),
  ];

  expect(migrate({ sqlite, migrationsDir: repoMigrations }).applied).toEqual([
    '0032_bill_schedules',
    '0033_bill_matches',
    '0034_recurring',
    '0035_statement_import',
    '0036_bill_parts',
    '0037_spread_spending',
    '0038_spread_choice',
    '0039_drop_postings_user_index',
  ]);
  expect(rows('bills')).toEqual(
    bills.map((bill) => ({ ...(bill as object), schedule: null })),
  );
  expect(rows('bill_payments')).toEqual(
    payments.map((payment) => ({
      ...(payment as object),
      amount_minor: null,
      currency: null,
      due_minor: null,
    })),
  );
  expect(rows('bill_skips')).toEqual(skips);
  expect(() => run("UPDATE bills SET schedule = 'not json'")).toThrow(/CHECK/);
});
