import type { MiddlewareHandler } from 'hono';
import type { AppDeps, AppEnv } from './env.ts';
import { problem } from './problem.ts';

export function requireUser(
  deps: Pick<AppDeps, 'currentUser'>,
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const user = await deps.currentUser(c.req.raw.headers);
    if (user === null) {
      return problem(c, 401, {
        detail: 'No user for this request.',
        code: 'unauthenticated',
      });
    }
    c.set('user', user);
    return next();
  };
}
