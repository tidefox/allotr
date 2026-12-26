// The ledger database: sql.js behind Kysely, with the ledger cache, and the
// forward-only migration runner.
import { payeeKey } from '@allotr/core';
import {
  withLedgerCache,
  type DB,
  type LedgerCacheOptions,
} from '@allotr/store';
import { Kysely, SqliteDialect } from 'kysely';
import type { Database } from 'sql.js';
import { sha256Hex } from './sha256.ts';
import { sqlJsAdapter } from './sqljs-dialect.ts';

export interface Migration {
  /** File name, `NNNN_lower_snake_case.sql`. */
  readonly name: string;
  readonly sql: string;
}

/** Functions and PRAGMAs a sql.js connection loses whenever export() runs. */
export function prepareConnection(sqlite: Database): void {
  sqlite.create_function('payee_key', (note: unknown) =>
    payeeKey(typeof note === 'string' ? note : null),
  );
  sqlite.run('PRAGMA foreign_keys = ON');
}

/** Applies, in one transaction, the migrations the database has not seen. */
export function migrate(
  sqlite: Database,
  migrations: readonly Migration[],
): { applied: number } {
  sqlite.run('BEGIN IMMEDIATE');
  try {
    sqlite.run(`CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY, checksum TEXT NOT NULL, applied_at TEXT NOT NULL
    ) STRICT`);
    const applied = new Map<string, string>();
    for (const row of sqlite.exec(
      'SELECT version, checksum FROM schema_migrations',
    )[0]?.values ?? [])
      applied.set(String(row[0]), String(row[1]));
    const known = new Set(migrations.map((m) => m.name.replace(/\.sql$/, '')));
    for (const version of applied.keys())
      if (!known.has(version))
        throw new Error(
          `The database has migration ${version}, which this build does not know (written by a newer version).`,
        );
    let count = 0;
    for (const m of migrations) {
      const version = m.name.replace(/\.sql$/, '');
      const checksum = sha256Hex(m.sql);
      const previous = applied.get(version);
      if (previous !== undefined) {
        if (previous !== checksum)
          throw new Error(`Migration ${version} changed after it was applied.`);
        continue;
      }
      sqlite.exec(m.sql);
      sqlite.run(
        'INSERT INTO schema_migrations (version, checksum, applied_at) VALUES (?, ?, ?)',
        [version, checksum, new Date().toISOString()],
      );
      count++;
    }
    sqlite.run('COMMIT');
    return { applied: count };
  } catch (error) {
    try {
      sqlite.run('ROLLBACK');
    } catch {
      // nothing open
    }
    throw error;
  }
}

/**
 * Kysely over a migrated database. Every statement passes the ledger cache,
 * which drops what a write could change (packages/store ledger-cache.ts).
 */
export function createKysely(
  sqlite: Database,
  options: LedgerCacheOptions = {},
): Kysely<DB> {
  return new Kysely<DB>({
    dialect: withLedgerCache(
      new SqliteDialect({ database: sqlJsAdapter(sqlite) }),
      { freeze: false, ...options },
    ),
  });
}
