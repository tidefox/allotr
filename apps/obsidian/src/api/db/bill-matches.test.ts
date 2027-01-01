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

// migrations/0033_bill_matches.sql against real SQLite, on a database that
// already has bill payments linked to entries that were edited or undone.

let dir: string;
let sqlite: Database.Database;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'allotr-matches-'));
  sqlite = openSqlite(join(dir, 'allotr.db'));
});

afterEach(() => {
  sqlite.close();
  rmSync(dir, { recursive: true, force: true });
});

const at = '2026-01-01T00:00:00.000Z';
const run = (sql: string, ...values: unknown[]) =>
  sqlite.prepare(sql).run(...values);

/** An expense of 900.00 from `account`, as the ledger stores one. */
function entry(id: string, account: string): void {
  run(
    `INSERT INTO transactions (id, user_id, kind, occurred_on, source, created_at)
     VALUES (?, 'u', 'expense', '2026-01-05', 'api', ?)`,
    id,
    at,
  );
  run(
    `INSERT INTO postings
       (id, user_id, transaction_id, account_id, amount_minor, currency, position)
     VALUES (?, 'u', ?, ?, -90000, 'USD', 0)`,
    `${id}-p`,
    id,
    account,
  );
}

function undo(id: string): void {
  run(
    `INSERT INTO transactions
       (id, user_id, kind, occurred_on, source, reverses_id, created_at)
     VALUES (?, 'u', 'reversal', '2026-01-05', 'api', ?, ?)`,
    `${id}-undo`,
    id,
    at,
  );
}

function replace(from: string, to: string, account: string): void {
  undo(from);
  entry(to, account);
  run(
    `INSERT INTO transaction_replacements (replacement_id, original_id, user_id)
     VALUES (?, ?, 'u')`,
    to,
    from,
  );
}

it('moves a mark to the version that stands, and adds dismissals', () => {
  const before = join(dir, 'migrations-0032');
  mkdirSync(before);
  for (const name of readdirSync(repoMigrations)) {
    if (name.endsWith('.sql') && name < '0033') {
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
  for (const id of ['a', 'other']) {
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
  run(
    `INSERT INTO bills
       (id, user_id, name, amount_minor, currency, account_id, due_day,
        created_at, updated_at)
     VALUES ('b', 'u', 'Rent', 90000, 'USD', 'a', 5, ?, ?)`,
    at,
    at,
  );
  // Edited twice, moved to another account, deleted, and untouched.
  entry('one', 'a');
  replace('one', 'two', 'a');
  replace('two', 'three', 'a');
  entry('moved', 'a');
  replace('moved', 'elsewhere', 'other');
  entry('gone', 'a');
  undo('gone');
  entry('kept', 'a');
  for (const [month, linked] of ['one', 'moved', 'gone', 'kept'].entries()) {
    const due = `2026-0${String(month + 1)}-05`;
    run(
      `INSERT INTO bill_payments
         (id, user_id, bill_id, due_on, paid_on, transaction_id, created_at)
       VALUES (?, 'u', 'b', ?, ?, ?, ?)`,
      `p-${linked}`,
      due,
      due,
      linked,
      at,
    );
  }

  expect(migrate({ sqlite, migrationsDir: repoMigrations }).applied).toEqual([
    '0033_bill_matches',
    '0034_recurring',
    '0035_statement_import',
    '0036_bill_parts',
    '0037_spread_spending',
    '0038_spread_choice',
    '0039_drop_postings_user_index',
  ]);
  expect(
    sqlite
      .prepare('SELECT id, transaction_id FROM bill_payments ORDER BY due_on')
      .all(),
  ).toEqual([
    { id: 'p-one', transaction_id: 'three' },
    { id: 'p-moved', transaction_id: 'moved' },
    { id: 'p-gone', transaction_id: 'gone' },
    { id: 'p-kept', transaction_id: 'kept' },
  ]);

  const dismiss = (entryId: string) => () =>
    run(
      `INSERT INTO bill_match_dismissals
         (user_id, bill_id, due_on, transaction_id, created_at)
       VALUES ('u', 'b', '2026-05-05', ?, ?)`,
      entryId,
      at,
    );
  dismiss('kept')();
  expect(dismiss('kept')).toThrow(/UNIQUE/);
  expect(dismiss('nothing')).toThrow(/FOREIGN KEY/);
});
