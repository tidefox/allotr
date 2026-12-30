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

// migrations/0030_payees.sql against real SQLite, on a database that already
// has entries: they keep their notes and have no payee.

let dir: string;
let sqlite: Database.Database;
const at = '2026-01-01T00:00:00.000Z';

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'allotr-payees-'));
  sqlite = openSqlite(join(dir, 'allotr.db'));
});

afterEach(() => {
  sqlite.close();
  rmSync(dir, { recursive: true, force: true });
});

function addUser(id: string) {
  sqlite
    .prepare(
      `INSERT INTO users (id, name, email, ledger_id, created_at, updated_at)
       VALUES (?, 'Sam', ? || '@example.com', ? || '-ledger', ?, ?)`,
    )
    .run(id, id, id, at, at);
}

function addEntry(id: string, kind: string, payeeId?: string) {
  const columns = payeeId === undefined ? '' : ', payee_id';
  sqlite
    .prepare(
      `INSERT INTO transactions
         (id, user_id, kind, occurred_on, created_at, source, note${columns})
       VALUES (?, 'u', ?, '2026-01-02', ?, 'api', 'Withdrawal'${
         payeeId === undefined ? '' : ', ?'
       })`,
    )
    .run(id, kind, at, ...(payeeId === undefined ? [] : [payeeId]));
}

function addPayee(id: string, userId: string, key: string) {
  sqlite
    .prepare(
      `INSERT INTO payees (id, user_id, name, name_key, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(id, userId, key, key, at, at);
}

it('keeps existing entries and their notes, with no payee', () => {
  const before = join(dir, 'migrations-0029');
  mkdirSync(before);
  for (const name of readdirSync(repoMigrations)) {
    if (name.endsWith('.sql') && name < '0030') {
      copyFileSync(join(repoMigrations, name), join(before, name));
    }
  }
  migrate({ sqlite, migrationsDir: before });
  addUser('u');
  addEntry('t1', 'expense');

  migrate({ sqlite, migrationsDir: repoMigrations });

  expect(
    sqlite.prepare('SELECT note, payee_id FROM transactions').all(),
  ).toEqual([{ note: 'Withdrawal', payee_id: null }]);
  expect(sqlite.prepare('SELECT count(*) AS n FROM payees').get()).toEqual({
    n: 0,
  });
});

it('keeps a payee to its own user, its kinds and one spelling', () => {
  migrate({ sqlite, migrationsDir: repoMigrations });
  addUser('u');
  addUser('v');
  addPayee('mine', 'u', 'bakery');
  addPayee('theirs', 'v', 'bakery');

  addEntry('t1', 'expense', 'mine');
  expect(() => {
    addEntry('t2', 'expense', 'theirs');
  }).toThrow(/belongs to the user/);
  expect(() => {
    addEntry('t3', 'transfer', 'mine');
  }).toThrow(/CHECK/);
  expect(() => {
    addPayee('again', 'u', 'bakery');
  }).toThrow(/UNIQUE/);
  // Deleting the user takes the payees and the entries with it.
  sqlite.prepare("DELETE FROM users WHERE id = 'u'").run();
  expect(sqlite.prepare('SELECT id FROM payees').all()).toEqual([
    { id: 'theirs' },
  ]);
});
