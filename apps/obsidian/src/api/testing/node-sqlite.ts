import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import Database from 'better-sqlite3';

// A file database through Node's SQLite, for tests that check what the
// migrations themselves build. The plugin runs sql.js (db/database.ts).

export function openSqlite(path: string): Database.Database {
  const sqlite = new Database(path);
  sqlite.pragma('foreign_keys = ON');
  return sqlite;
}

/** Applies the files the database has not seen; returns their versions. */
export function migrate({
  sqlite,
  migrationsDir,
}: {
  sqlite: Database.Database;
  migrationsDir: string;
}): { applied: string[] } {
  sqlite.exec(
    'CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY) STRICT',
  );
  const seen = new Set(
    sqlite.prepare('SELECT version FROM schema_migrations').pluck().all(),
  );
  const applied: string[] = [];
  sqlite.transaction(() => {
    for (const name of readdirSync(migrationsDir).sort()) {
      const version = basename(name, '.sql');
      if (!name.endsWith('.sql') || seen.has(version)) continue;
      sqlite.exec(readFileSync(join(migrationsDir, name), 'utf8'));
      sqlite
        .prepare('INSERT INTO schema_migrations (version) VALUES (?)')
        .run(version);
      applied.push(version);
    }
  })();
  return { applied };
}
