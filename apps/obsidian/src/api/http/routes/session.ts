import { sessionSchema } from '@allotr/shared';
import { createRoute, type OpenAPIHono } from '@hono/zod-openapi';
import type { AppDeps, AppEnv } from '../env.ts';
import { requireUser } from '../guards.ts';
import { json, unauthenticated } from '../openapi.ts';

const sessionRoute = createRoute({
  method: 'get',
  path: '/v1/session',
  tags: ['Users'],
  summary: "The ledger's user",
  responses: {
    200: json(sessionSchema, 'The current user.'),
    401: unauthenticated,
  },
});

export function registerSessionRoutes(
  app: OpenAPIHono<AppEnv>,
  deps: AppDeps,
): void {
  app.use('/v1/session', requireUser(deps));
  app.openapi(sessionRoute, (c) => c.json({ user: c.get('user') }, 200));
}
