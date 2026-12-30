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

// migrations/0029_reconciliation_explained.sql against real SQLite, on a
// database that already has a reconciliation: it is kept, not explained.

let dir: string;
let sqlite: Database.Database;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'allotr-explained-'));
  sqlite = openSqlite(join(dir, 'allotr.db'));
});

afterEach(() => {
  sqlite.close();
  rmSync(dir, { recursive: true, force: true });
});

it('marks no existing reconciliation as explained', () => {
  const before = join(dir, 'migrations-0028');
  mkdirSync(before);
  for (const name of readdirSync(repoMigrations)) {
    if (name.endsWith('.sql') && name < '0029') {
      copyFileSync(join(repoMigrations, name), join(before, name));
    }
  }
  migrate({ sqlite, migrationsDir: before });
  const at = '2026-01-01T00:00:00.000Z';
  sqlite
    .prepare(
      `INSERT INTO users (id, name, email, ledger_id, created_at, updated_at)
       VALUES ('u', 'Sam', 'sam@example.com', 'l', ?, ?)`,
    )
    .run(at, at);
  sqlite
    .prepare(
      `INSERT INTO accounts
         (id, user_id, name, kind, budget_group, currency, created_at, updated_at)
       VALUES ('a', 'u', 'Everyday', 'asset', 'on', 'USD', ?, ?)`,
    )
    .run(at, at);
  sqlite
    .prepare(
      `INSERT INTO reconciliations
         (id, user_id, account_id, currency, on_date, stated_minor,
          computed_minor, created_at)
       VALUES ('r', 'u', 'a', 'USD', '2026-01-02', 500, 500, ?)`,
    )
    .run(at);

  migrate({ sqlite, migrationsDir: repoMigrations });

  expect(
    sqlite
      .prepare('SELECT on_date, stated_minor, explained FROM reconciliations')
      .all(),
  ).toEqual([{ on_date: '2026-01-02', stated_minor: 500, explained: 0 }]);
});
