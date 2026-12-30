import {
  createPayeeBodySchema,
  deletePayeeQuerySchema,
  idParamSchema,
  listPayeesQuerySchema,
  payeeListSchema,
  payeeSchema,
  updatePayeeBodySchema,
} from '@allotr/shared';
import { createRoute, type OpenAPIHono } from '@hono/zod-openapi';
import {
  createPayee,
  deletePayee,
  listPayees,
  updatePayee,
} from '@allotr/store';
import type { AppDeps, AppEnv } from '../env.ts';
import { requireUser } from '../guards.ts';
import {
  forbidden,
  json,
  problemResponse,
  unauthenticated,
} from '../openapi.ts';

// Payees: who was paid, or who paid (ADR 0044).

const tags = ['Payees'];
const invalid = problemResponse('The request is invalid.');
const notFound = problemResponse('There is no such payee.');
const signedIn = { 401: unauthenticated, 403: forbidden };
const nameTaken = problemResponse(
  'Another payee has this name (`payee_name_taken`).',
);

const listRoute = createRoute({
  method: 'get',
  path: '/v1/payees',
  tags,
  summary: 'List payees',
  description:
    'By name. Merged payees are left out, and archived ones unless asked for.',
  request: { query: listPayeesQuerySchema },
  responses: {
    200: json(payeeListSchema, 'The payees.'),
    400: invalid,
    ...signedIn,
  },
});

const createRouteDef = createRoute({
  method: 'post',
  path: '/v1/payees',
  tags,
  summary: 'Add a payee',
  description: 'Entries also create payees from names not seen before.',
  request: {
    body: {
      content: { 'application/json': { schema: createPayeeBodySchema } },
    },
  },
  responses: {
    201: json(payeeSchema, 'The new payee.'),
    400: invalid,
    ...signedIn,
    409: nameTaken,
  },
});

const updateRoute = createRoute({
  method: 'patch',
  path: '/v1/payees/{id}',
  tags,
  summary: 'Rename, archive or set the default categories of a payee',
  description: 'A rename shows on every entry; none is rewritten.',
  request: {
    params: idParamSchema,
    body: {
      content: { 'application/json': { schema: updatePayeeBodySchema } },
    },
  },
  responses: {
    200: json(payeeSchema, 'The payee after the change.'),
    400: invalid,
    ...signedIn,
    404: notFound,
    409: nameTaken,
  },
});

const deleteRoute = createRoute({
  method: 'delete',
  path: '/v1/payees/{id}',
  tags,
  summary: 'Delete a payee, or merge it into another',
  description:
    'A payee that entries name cannot be deleted: merge it (`mergeInto`), after which its entries count under the other, or archive it.',
  request: { params: idParamSchema, query: deletePayeeQuerySchema },
  responses: {
    204: { description: 'Deleted or merged.' },
    400: invalid,
    ...signedIn,
    404: notFound,
    409: problemResponse('Entries name it (code `payee_in_use`).'),
  },
});

export function registerPayeeRoutes(
  app: OpenAPIHono<AppEnv>,
  deps: AppDeps,
): void {
  const { db, now } = deps;
  app.use('/v1/payees', requireUser(deps));
  app.use('/v1/payees/*', requireUser(deps));

  app.openapi(listRoute, async (c) => {
    const { includeArchived } = c.req.valid('query');
    const payees = await listPayees(
      db,
      c.get('user').id,
      includeArchived === true,
    );
    return c.json({ payees }, 200);
  });

  app.openapi(createRouteDef, async (c) => {
    const body = c.req.valid('json');
    return c.json(await createPayee(db, c.get('user').id, body, now()), 201);
  });

  app.openapi(updateRoute, async (c) => {
    const { id } = c.req.valid('param');
    const body = c.req.valid('json');
    return c.json(
      await updatePayee(db, c.get('user').id, id, body, now()),
      200,
    );
  });

  app.openapi(deleteRoute, async (c) => {
    const { id } = c.req.valid('param');
    const { mergeInto } = c.req.valid('query');
    await deletePayee(db, c.get('user').id, id, mergeInto, now());
    return c.body(null, 204);
  });
}
