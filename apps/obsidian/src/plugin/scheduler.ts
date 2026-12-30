// The scheduled work: auto-posting of repeating entries, then reminders
// (docs/architecture.md "Scheduled jobs"). Apart from main.ts so that what it
// may do, and when not, is tested without Obsidian.
import type { Kysely } from 'kysely';
import type { DB } from '@allotr/store';
import type { Logger } from '../api/logger.ts';
import { runRecurring } from '../api/recurring.ts';
import { runReminders } from '../api/reminders.ts';

export interface ScheduledTarget {
  readonly db: Kysely<DB>;
  exclusive<T>(
    work: () => Promise<T>,
    changed?: (result: T) => boolean,
  ): Promise<T>;
}

export interface ScheduledState {
  /** The data is being replaced by another copy: nothing may write it. */
  replacing: boolean;
  /**
   * Another device's data waits for the user's choice. Nothing is posted
   * until then, as either side may have posted it already.
   */
  conflict: boolean;
}

export interface ScheduledSummary {
  posted: number;
  held: number;
  reminders: number;
}

export async function runScheduled(
  target: ScheduledTarget,
  state: ScheduledState,
  now: Date,
  logger?: Logger,
): Promise<ScheduledSummary> {
  if (state.replacing) return { posted: 0, held: 0, reminders: 0 };
  const recurring = state.conflict
    ? { posted: 0, held: 0 }
    : await target.exclusive(
        () => runRecurring(target.db, now, logger),
        (s) => s.posted + s.held > 0,
      );
  const { created } = await target.exclusive(
    () => runReminders(target.db, now, logger),
    (s) => s.created > 0,
  );
  return { ...recurring, reminders: created };
}
