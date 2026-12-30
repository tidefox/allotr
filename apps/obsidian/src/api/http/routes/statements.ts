import {
  idParamSchema,
  statementImportListSchema,
  statementPreviewSchema,
  statementRequestSchema,
  statementResultSchema,
  statementUndoSchema,
} from '@allotr/shared';
import { createRoute, type OpenAPIHono } from '@hono/zod-openapi';
import { bodyLimit } from 'hono/body-limit';
import { listStatementImports, undoStatementImport } from '@allotr/store';
import { commitStatementFile, previewStatementFile } from '../../statements.ts';
import type { AppDeps, AppEnv } from '../env.ts';
import { requireUser } from '../guards.ts';
import {
  forbidden,
  json,
  problemResponse,
  unauthenticated,
} from '../openapi.ts';
import { problem } from '../problem.ts';

// Importing bank statement files into one account (docs/domain.md
// "Statement import", ADR 0049).

const maxBytes = 5 * 1024 * 1024;
const tags = ['Import'];
const signedIn = { 401: unauthenticated, 403: forbidden };
const request = {
  body: {
    content: { 'application/json': { schema: statementRequestSchema } },
    required: true,
  },
};
const refused = problemResponse(
  'The file cannot be read as a statement for this account (`statement_*`), or the request is invalid.',
);
const held =
  "Data is being replaced, or another device's data waits for a choice (`import_held`).";

const previewRoute = createRoute({
  method: 'post',
  path: '/v1/statements/preview',
  tags,
  summary: 'Read a statement and say what importing it would do',
  description:
    'Writes nothing. Answers with what must be asked about the file, and each row as new, already logged or left out, with the chosen decisions applied.',
  request,
  responses: {
    200: json(statementPreviewSchema, 'The review.'),
    400: refused,
    ...signedIn,
    404: problemResponse('There is no such account.'),
    409: problemResponse('The account is archived (`account_archived`).'),
    413: problemResponse('The request is too large.'),
  },
});

const commitRoute = createRoute({
  method: 'post',
  path: '/v1/statements/commit',
  tags,
  summary: 'Import a statement',
  description:
    'Reads the file again, works out again what the ledger has, and writes the chosen rows in one database transaction. Sending it twice adds nothing twice.',
  request,
  responses: {
    200: json(statementResultSchema, 'What was written.'),
    400: refused,
    ...signedIn,
    404: problemResponse('There is no such account.'),
    409: problemResponse(
      `The ledger changed since the review (\`statement_stale\`), or: ${held}`,
    ),
    413: problemResponse('The request is too large.'),
  },
});

const listRoute = createRoute({
  method: 'get',
  path: '/v1/statements/imports',
  tags,
  summary: 'The latest imports that can be undone',
  responses: {
    200: json(statementImportListSchema, 'Newest first.'),
    ...signedIn,
  },
});

const undoRoute = createRoute({
  method: 'post',
  path: '/v1/statements/imports/{id}/undo',
  tags,
  summary: 'Undo an import',
  description:
    'Deletes the entries it recorded, with reversals, and turns entries it made into transfers back. Entries changed since stay and are counted.',
  request: { params: idParamSchema },
  responses: {
    200: json(statementUndoSchema, 'What was undone and what stayed.'),
    ...signedIn,
    404: problemResponse('There is no such import.'),
    409: problemResponse(`It has been undone already, or: ${held}`),
  },
});

export function registerStatementRoutes(
  app: OpenAPIHono<AppEnv>,
  deps: AppDeps,
): void {
  const { db, now, importHeld } = deps;
  app.use('/v1/statements/*', requireUser(deps));
  app.use(
    '/v1/statements/*',
    bodyLimit({
      maxSize: maxBytes,
      onError: (c) =>
        problem(c, 413, {
          detail: 'The file is larger than 2 MB.',
          code: 'statement_too_large',
        }),
    }),
  );
  const heldProblem = {
    detail:
      "Allotr is replacing its data, or waits for you to choose between this device's data and another's. Finish that first, then import.",
    code: 'import_held',
  };

  app.openapi(previewRoute, async (c) =>
    c.json(
      await previewStatementFile(
        db,
        c.get('user').id,
        c.req.valid('json'),
        now(),
      ),
      200,
    ),
  );

  app.openapi(commitRoute, async (c) => {
    if (importHeld?.() === true) return problem(c, 409, heldProblem);
    return c.json(
      await commitStatementFile(
        db,
        c.get('user').id,
        c.req.valid('json'),
        now(),
      ),
      200,
    );
  });

  app.openapi(listRoute, async (c) =>
    c.json({ imports: await listStatementImports(db, c.get('user').id) }, 200),
  );

  app.openapi(undoRoute, async (c) => {
    if (importHeld?.() === true) return problem(c, 409, heldProblem);
    return c.json(
      await undoStatementImport(
        db,
        c.get('user').id,
        c.req.valid('param').id,
        now(),
      ),
      200,
    );
  });
}
