import type { Kysely } from 'kysely';
import type { DB } from '@allotr/store';
import { createTestApp } from './app.ts';
import { createTestDatabase, insertUser } from './database.ts';
import { createClient, type TestClient } from './http-client.ts';

// The app over one database with two users, for API integration tests. The
// second user checks that nobody reads or changes another's ledger.

export interface TwoUsers {
  readonly app: ReturnType<typeof createTestApp>;
  /** The app's database, for setup and checks. */
  readonly db: Kysely<DB>;
  readonly alice: TestClient;
  readonly bob: TestClient;
  close(): Promise<void>;
}

/** `now` fixes the app's clock, for tests of the user's calendar day. */
export async function startWithTwoUsers(
  options: { now?: () => Date } = {},
): Promise<TwoUsers> {
  const db = createTestDatabase();
  // A ledger that starts when the test runs, like a first run of the plugin.
  const createdAt = (options.now?.() ?? new Date()).toISOString();
  await insertUser(db, 'alice', 'admin', createdAt);
  await insertUser(db, 'bob', 'user', createdAt);
  const app = createTestApp(db, options);
  return {
    app,
    db,
    alice: createClient(app, 'alice'),
    bob: createClient(app, 'bob'),
    close: () => db.destroy(),
  };
}

export async function userIdOf(client: TestClient): Promise<string> {
  const session = await client.get('/v1/session');
  return (session.body as { user: { id: string } }).user.id;
}
