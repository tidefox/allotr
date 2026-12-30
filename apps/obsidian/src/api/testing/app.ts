import type { Kysely } from 'kysely';
import type { DB } from '@allotr/store';
import { createApp } from '../http/app.ts';
import { silentLogger } from '../logger.ts';

/** The header a test request names its user with. */
export const TEST_USER_HEADER = 'x-test-user';

// The app wired to a database. Whoever the test header names is signed in.
export function createTestApp(
  db: Kysely<DB>,
  options: { now?: () => Date; importHeld?: () => boolean } = {},
) {
  return createApp({
    db,
    logger: silentLogger,
    now: options.now ?? (() => new Date()),
    ...(options.importHeld === undefined
      ? {}
      : { importHeld: options.importHeld }),
    currentUser: (headers) => {
      const id = headers.get(TEST_USER_HEADER);
      return Promise.resolve(id === null ? null : { id, name: `Test ${id}` });
    },
  });
}
