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

// migrations/0028_bill_carry_over_and_skips.sql against real SQLite, on a
// database that already has bills: each starts carrying over at the last day
// something was recorded, so older unmarked due dates are not reserved.

let dir: string;
let sqlite: Database.Database;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'allotr-bill-carry-'));
  sqlite = openSqlite(join(dir, 'allotr.db'));
});

afterEach(() => {
  sqlite.close();
  rmSync(dir, { recursive: true, force: true });
});

it('starts carry-over at the latest recorded activity of each user', () => {
  const before = join(dir, 'migrations-0027');
  mkdirSync(before);
  for (const name of readdirSync(repoMigrations)) {
    if (name.endsWith('.sql') && name < '0028') {
      copyFileSync(join(repoMigrations, name), join(before, name));
    }
  }
  migrate({ sqlite, migrationsDir: before });

  const user = sqlite.prepare(
    `INSERT INTO users (id, name, email, ledger_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
  );
  const account = sqlite.prepare(
    `INSERT INTO accounts
       (id, user_id, name, kind, budget_group, currency, created_at, updated_at)
     VALUES (?, ?, 'Everyday', 'asset', 'on', 'USD', ?, ?)`,
  );
  const bill = sqlite.prepare(
    `INSERT INTO bills
       (id, user_id, name, amount_minor, currency, account_id, due_day,
        created_at, updated_at)
     VALUES (?, ?, ?, 1000, 'USD', ?, 5, ?, ?)`,
  );
  const entry = sqlite.prepare(
    `INSERT INTO transactions
       (id, user_id, kind, occurred_on, source, created_at)
     VALUES (?, ?, 'expense', ?, 'api', ?)`,
  );
  const jan = '2026-01-10T08:00:00.000Z';
  const mar = '2026-03-10T08:00:00.000Z';
  for (const id of ['u1', 'u2']) {
    user.run(id, id, `${id}@example.test`, `ledger-${id}`);
    account.run(`a-${id}`, id, jan, jan);
  }
  bill.run('old', 'u1', 'Rent', 'a-u1', jan, jan);
  bill.run('new', 'u1', 'Water', 'a-u1', '2026-04-02T08:00:00.000Z', jan);
  bill.run('quiet', 'u2', 'Phone', 'a-u2', jan, jan);
  // Back-dated, but recorded on 10 March.
  entry.run('t1', 'u1', '2026-02-01', mar);

  expect(migrate({ sqlite, migrationsDir: repoMigrations }).applied).toContain(
    '0028_bill_carry_over_and_skips',
  );
  expect(
    sqlite.prepare('SELECT id, carry_from FROM bills ORDER BY id').raw().all(),
  ).toEqual([
    ['new', '2026-04-02'],
    ['old', '2026-03-10'],
    ['quiet', '2026-01-10'],
  ]);
});
