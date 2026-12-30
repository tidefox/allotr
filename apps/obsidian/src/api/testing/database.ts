import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Kysely } from 'kysely';
import initSqlJs, { type Database } from 'sql.js';
import { seedLedger, type DB, type LedgerCacheOptions } from '@allotr/store';
import { createKysely, migrate, prepareConnection } from '../db/database.ts';

export const repoMigrations = join(
  import.meta.dirname,
  '../../../../../migrations',
);

const SQL = await initSqlJs();
const migrations = readdirSync(repoMigrations)
  .filter((name) => name.endsWith('.sql'))
  .sort()
  .map((name) => ({
    name,
    sql: readFileSync(join(repoMigrations, name), 'utf8'),
  }));

/** A migrated in-memory sql.js database, the engine the plugin ships. */
export function createTestSqlite(): Database {
  const sqlite = new SQL.Database();
  prepareConnection(sqlite);
  migrate(sqlite, migrations);
  return sqlite;
}

export function createTestDatabase(
  options: LedgerCacheOptions = {},
): Kysely<DB> {
  // Frozen cached values make a caller that mutates one fail here.
  return createKysely(createTestSqlite(), { freeze: true, ...options });
}

export async function insertUser(
  db: Kysely<DB>,
  id: string,
  role: 'admin' | 'user' = 'user',
  createdAt = '2026-01-01T00:00:00.000Z',
): Promise<void> {
  const ledgerId = globalThis.crypto.randomUUID();
  await db.transaction().execute(async (trx) => {
    await trx
      .insertInto('users')
      .values({
        id,
        name: `Test ${id}`,
        email: `${id}@example.test`,
        role,
        ledger_id: ledgerId,
        created_at: createdAt,
        updated_at: createdAt,
      })
      .execute();
    // The seed runs in the same transaction, as the plugin's first run does.
    await seedLedger(trx, {
      userId: id,
      ledgerId,
      createdAt,
      defaultCurrency: 'USD',
    });
  });
}
