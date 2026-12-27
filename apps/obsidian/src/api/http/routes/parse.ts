import { parsedLineViewSchema, parseLineQuerySchema } from '@allotr/shared';
import { createRoute, type OpenAPIHono } from '@hono/zod-openapi';
import { parseUserLine } from '../../parse-line.ts';
import type { AppDeps, AppEnv } from '../env.ts';
import { requireUser } from '../guards.ts';
import {
  forbidden,
  json,
  problemResponse,
  unauthenticated,
} from '../openapi.ts';

// The command line's grammar (FR-I1, FR-I4). A GET, because it is asked on
// every keystroke and anything else marks the database as changed.

const parseRoute = createRoute({
  method: 'get',
  path: '/v1/parse',
  tags: ['Command line'],
  summary: 'What a typed line means',
  description:
    "Reads one line of the command grammar (docs/grammar.md) against the user's accounts, categories, tags and people, without recording anything. A half-typed line is a normal request: what was understood comes back as fields with their place in the line, what is still needed in `missing`, and what is wrong in `problems`, each with a stable `code`, the offending `text` and the closest valid `suggestion`. Unknown words are never guessed at: they are a problem and are listed in `unknown`. `status` is `ready` only when the entry can be recorded as it stands. `lastUsed` is a hint, not part of the answer: the category and account of the latest entry whose note matches the unknown words. Entries, splits, split bills (`owe:`) and transfers are parsed; every other form is named with the status `unsupported`.",
  request: { query: parseLineQuerySchema },
  responses: {
    200: json(parsedLineViewSchema, 'What the line means so far.'),
    400: problemResponse('The request is invalid.'),
    401: unauthenticated,
    403: forbidden,
    404: problemResponse('There is no such default account.'),
    409: problemResponse('The default account is archived.'),
  },
});

export function registerParseRoutes(
  app: OpenAPIHono<AppEnv>,
  deps: AppDeps,
): void {
  const { db, now } = deps;
  app.use('/v1/parse', requireUser(deps));
  app.openapi(parseRoute, async (c) =>
    c.json(
      await parseUserLine(db, c.get('user').id, c.req.valid('query'), now()),
      200,
    ),
  );
}
