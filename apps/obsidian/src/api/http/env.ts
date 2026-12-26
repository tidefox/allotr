import type { SessionUser } from '@allotr/shared';
import type { DB } from '@allotr/store';
import type { Kysely } from 'kysely';
import type { Logger } from '../logger.ts';

export interface AppDeps {
  readonly db: Kysely<DB>;
  /** Who is asking; the plugin always answers with its one local user. */
  readonly currentUser: (headers: Headers) => Promise<SessionUser | null>;
  readonly logger: Logger;
  readonly now: () => Date;
}

export interface AppEnv {
  Variables: { user: SessionUser };
}
