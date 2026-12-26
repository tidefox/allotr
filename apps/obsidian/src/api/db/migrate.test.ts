import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { migrate } from './database.ts';

const SQL = await initSqlJs();
const first = { name: '0001_first.sql', sql: 'CREATE TABLE a (id INTEGER);' };
const second = { name: '0002_second.sql', sql: 'CREATE TABLE b (id INTEGER);' };

const tables = (db: InstanceType<typeof SQL.Database>) =>
  db
    .exec(
      "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
    )[0]
    ?.values.flat();

describe('migrate', () => {
  it('applies only what the database has not seen', () => {
    const db = new SQL.Database();
    expect(migrate(db, [first])).toEqual({ applied: 1 });
    expect(migrate(db, [first, second])).toEqual({ applied: 1 });
    expect(migrate(db, [first, second])).toEqual({ applied: 0 });
    expect(tables(db)).toEqual(['a', 'b', 'schema_migrations']);
  });

  it('refuses a changed or unknown migration', () => {
    const db = new SQL.Database();
    migrate(db, [first, second]);
    expect(() => migrate(db, [first, { ...second, sql: '-- x' }])).toThrow(
      'changed after it was applied',
    );
    expect(() => migrate(db, [first])).toThrow('does not know');
  });

  it('applies none of a batch when one fails', () => {
    const db = new SQL.Database();
    expect(() =>
      migrate(db, [first, { name: '0002_bad.sql', sql: 'NOT SQL;' }]),
    ).toThrow();
    expect(tables(db)).toBeUndefined();
  });
});
