// A ledger file written by the previously shipped sql.js must open unchanged in
// the current one, and the other way round (a downgrade, or a device that has
// not updated yet). Uses the real migrations and made-up rows.
// `sql.js-previous` is the version before the last bump: move it with each bump.
//   node harness/sqljs-compat.mjs
import './watchdog.mjs';
import { deepStrictEqual } from 'node:assert';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';

const require = createRequire(import.meta.url);
const root = resolve(import.meta.dirname, '../../..');

// The wasm file the plugin ships, with the glue that loads it in Node.
async function load(name) {
  const entry = require.resolve(name);
  const wasmBinary = readFileSync(
    join(dirname(entry), 'sql-wasm-browser.wasm'),
  );
  const init = require(join(dirname(entry), 'sql-wasm-browser.js'));
  const { version } = JSON.parse(
    readFileSync(join(dirname(entry), '../package.json'), 'utf8'),
  );
  return { version, SQL: await init({ wasmBinary }) };
}

function open({ SQL }, bytes) {
  const db = new SQL.Database(bytes);
  db.create_function('payee_key', (note) => note);
  db.run('PRAGMA foreign_keys = ON');
  return db;
}

function write(engine) {
  const db = open(engine);
  const migrations = readdirSync(join(root, 'migrations'))
    .filter((f) => f.endsWith('.sql'))
    .sort();
  for (const name of migrations)
    db.run(readFileSync(join(root, 'migrations', name), 'utf8'));
  const at = '2026-03-02T08:00:00.000Z';
  db.run(
    'INSERT INTO users (id, name, email, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
    ['u1', 'Sample ผู้ใช้', 'sample@example.test', at, at],
  );
  db.run(
    'INSERT INTO user_settings (user_id, key, value, updated_at) VALUES (?, ?, ?, ?)',
    ['u1', 'timeZone', JSON.stringify('UTC'), at],
  );
  db.run(
    'CREATE TABLE compat_probe (i INTEGER, r REAL, t TEXT, b BLOB, n TEXT) STRICT',
  );
  for (let i = 0; i < 2000; i++)
    db.run('INSERT INTO compat_probe VALUES (?, ?, ?, ?, NULL)', [
      i === 0 ? Number.MAX_SAFE_INTEGER : -i * 1000,
      i / 7,
      `แถว ${i} €`,
      new Uint8Array([i % 256, 0, 255]),
    ]);
  const bytes = db.export();
  db.close();
  return bytes;
}

function dump(db) {
  const rows = (sql) => db.exec(sql)[0]?.values ?? [];
  const schema = rows(
    'SELECT type, name, tbl_name, sql FROM sqlite_schema ORDER BY type, name',
  );
  return {
    integrity: rows('PRAGMA integrity_check'),
    foreignKeys: rows('PRAGMA foreign_key_check'),
    schema,
    tables: Object.fromEntries(
      schema
        .filter(([type]) => type === 'table')
        .map(([, name]) => [name, rows(`SELECT * FROM "${name}"`)]),
    ),
  };
}

const previous = await load('sql.js-previous');
const current = await load('sql.js');
let failures = 0;

for (const [from, to] of [
  [previous, current],
  [current, previous],
]) {
  const label = `written by ${from.version}, opened by ${to.version}`;
  try {
    const written = write(from);
    const source = open(from, written);
    const expected = dump(source);
    source.close();
    deepStrictEqual(expected.integrity, [['ok']]);
    const target = open(to, written);
    deepStrictEqual(dump(target), expected);
    // It stays writable, and the version it came from reads the result.
    target.run("INSERT INTO compat_probe (i, t) VALUES (1, 'after')");
    const changed = dump(target);
    const back = open(from, target.export());
    deepStrictEqual(dump(back), changed);
    target.close();
    back.close();
    console.log(`PASS ${label} (${expected.schema.length} schema objects)`);
  } catch (error) {
    failures++;
    console.log(`FAIL ${label} -- ${error.message}`);
  }
}
process.exit(failures === 0 ? 0 : 1);
