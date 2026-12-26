import {
  markReadBodySchema,
  reminderListSchema,
} from '@allotr/shared';
import { createRoute, type OpenAPIHono } from '@hono/zod-openapi';
import { listReminders, markRead } from '../../reminders.ts';
import type { AppDeps, AppEnv } from '../env.ts';
import { requireUser } from '../guards.ts';
import {
  forbidden,
  json,
    unauthenticated,
} from '../openapi.ts';

// The in-app reminder feed (ADR 0024).

const signedIn = { 401: unauthenticated, 403: forbidden };

const listRoute = createRoute({
  method: 'get',
  path: '/v1/reminders',
  tags: ['Reminders'],
  summary: 'The in-app reminder feed',
  description:
    'Bills due today or tomorrow, IOUs due or overdue (weekly while overdue) and the weekly review, newest first, at most 50, with how many are unread. The plugin creates them on a timer; each is created once.',
  responses: { 200: json(reminderListSchema, 'The feed.'), ...signedIn },
});

const readRoute = createRoute({
  method: 'post',
  path: '/v1/reminders/read',
  tags: ['Reminders'],
  summary: 'Mark reminders read',
  description:
    'The given IDs, or every unread reminder when `ids` is left out.',
  request: {
    body: { content: { 'application/json': { schema: markReadBodySchema } } },
  },
  responses: { 204: { description: 'Marked.' }, ...signedIn },
});

export function registerReminderRoutes(
  app: OpenAPIHono<AppEnv>,
  deps: AppDeps,
): void {
  const { db, now } = deps;
  app.use('/v1/reminders', requireUser(deps));
  app.use('/v1/reminders/*', requireUser(deps));

  app.openapi(listRoute, async (c) =>
    c.json(await listReminders(db, c.get('user').id), 200),
  );

  app.openapi(readRoute, async (c) => {
    await markRead(db, c.get('user').id, c.req.valid('json').ids, now());
    return c.body(null, 204);
  });
}
