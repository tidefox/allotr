import type { Kysely } from 'kysely';
import { postRecurring, type DB, type PostSummary } from '@allotr/store';
import type { Logger } from './logger.ts';

// The scheduled job's auto-posting (docs/domain.md "Recurring entries"): one
// pass over every user. Safe to run as often as wanted.
export async function runRecurring(
  db: Kysely<DB>,
  now: Date,
  logger?: Logger,
): Promise<PostSummary> {
  const users = await db.selectFrom('users').select('id').execute();
  let posted = 0;
  let held = 0;
  for (const { id: userId } of users) {
    const done = await postRecurring(db, userId, now, (error, recurringId) => {
      // One template's problem must not stop the others.
      logger?.error({ err: error, userId, recurringId }, 'auto-post failed');
    });
    posted += done.posted;
    held += done.held;
  }
  return { posted, held };
}
