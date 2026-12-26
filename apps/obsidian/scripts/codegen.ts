// Regenerates packages/store/src/schema.ts from the migrations with
// kysely-codegen.
// `--verify` fails instead of writing when the committed file is stale.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';

const root = join(import.meta.dirname, '..');
const migrations = join(root, '../../migrations');
const dir = mkdtempSync(join(tmpdir(), 'allotr-codegen-'));
const databasePath = join(dir, 'schema.db');

try {
  const sqlite = new Database(databasePath);
  for (const name of readdirSync(migrations).sort())
    if (name.endsWith('.sql'))
      sqlite.exec(readFileSync(join(migrations, name), 'utf8'));
  // The bookkeeping table the migration runner makes, which is in the schema.
  sqlite.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version TEXT PRIMARY KEY, checksum TEXT NOT NULL, applied_at TEXT NOT NULL
  ) STRICT`);
  sqlite.close();

  execFileSync(
    'kysely-codegen',
    [
      '--dialect=sqlite',
      `--url=${databasePath}`,
      `--out-file=${join(root, '../../packages/store/src/schema.ts')}`,
      ...process.argv.slice(2).filter((arg) => arg === '--verify'),
    ],
    { cwd: root, stdio: 'inherit' },
  );
} finally {
  rmSync(dir, { recursive: true, force: true });
}
