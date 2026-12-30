import {
  createRecurringBodySchema,
  idParamSchema,
  loggedRecurringSchema,
  logRecurringBodySchema,
  recurringDateParamSchema,
  recurringListSchema,
  recurringPreviewBodySchema,
  recurringPreviewSchema,
  recurringSchema,
  updateRecurringBodySchema,
} from '@allotr/shared';
import { createRoute, type OpenAPIHono } from '@hono/zod-openapi';
import {
  createRecurring,
  deleteRecurring,
  listRecurring,
  logRecurring,
  previewRecurringSchedule,
  reopenRecurring,
  skipRecurring,
  updateRecurring,
} from '@allotr/store';
import type { AppDeps, AppEnv } from '../env.ts';
import { requireUser } from '../guards.ts';
import {
  forbidden,
  json,
  problemResponse,
  unauthenticated,
} from '../openapi.ts';

// Repeating income and transfers (docs/domain.md "Recurring entries").

const tags = ['Recurring'];
const invalid = problemResponse(
  "The request is invalid, the amount is not in the account's currency (`currency_mismatch`), or auto-posting is not possible (`recurring_paycheck_auto`, `recurring_currencies_auto`).",
);
const notFound = problemResponse('There is no such repeating entry.');
const signedIn = { 401: unauthenticated, 403: forbidden };
const body = <T>(schema: T) => ({
  body: { content: { 'application/json': { schema } } },
});

const listRoute = createRoute({
  method: 'get',
  path: '/v1/recurring',
  tags,
  summary: 'List repeating income and transfers',
  description:
    'With the due dates that wait for the user and, for each, the entry that looks to have recorded it already. Nothing here is money.',
  responses: { 200: json(recurringListSchema, 'Every one.'), ...signedIn },
});

const createRouteDef = createRoute({
  method: 'post',
  path: '/v1/recurring',
  tags,
  summary: 'Add a repeating income or transfer',
  description:
    'Records nothing now. Due dates from today on are reminded of (`mode: remind`, the default), recorded by the scheduled job (`auto`) or neither (`off`).',
  request: body(createRecurringBodySchema),
  responses: {
    201: json(recurringSchema, 'The new one.'),
    400: invalid,
    ...signedIn,
    404: problemResponse('There is no such account.'),
    409: problemResponse('The account is archived (`account_archived`).'),
  },
});

const previewRoute = createRoute({
  method: 'post',
  path: '/v1/recurring/schedule-preview',
  tags,
  summary: 'The next due date a schedule would give',
  description: 'Writes nothing.',
  request: body(recurringPreviewBodySchema),
  responses: {
    200: json(recurringPreviewSchema, 'The next due date.'),
    400: invalid,
    ...signedIn,
    404: notFound,
  },
});

const updateRoute = createRoute({
  method: 'patch',
  path: '/v1/recurring/{id}',
  tags,
  summary: 'Change, pause or resume',
  description:
    'Entries already recorded stay as they are. A new `schedule` keeps the open due dates up to today. `mode: off` pauses; resuming starts from today.',
  request: { params: idParamSchema, ...body(updateRecurringBodySchema) },
  responses: {
    200: json(recurringSchema, 'After the change.'),
    400: invalid,
    ...signedIn,
    404: notFound,
    409: problemResponse('The account is archived (`account_archived`).'),
  },
});

const deleteRouteDef = createRoute({
  method: 'delete',
  path: '/v1/recurring/{id}',
  tags,
  summary: 'Delete',
  description: 'Removes it and what became of its dates. Entries stay.',
  request: { params: idParamSchema },
  responses: { 204: { description: 'Deleted.' }, ...signedIn, 404: notFound },
});

const logRoute = createRoute({
  method: 'post',
  path: '/v1/recurring/{id}/dates/{dueOn}/log',
  tags,
  summary: 'Log a due date',
  description:
    'Records the entry, dated the due date unless `occurredOn` says another day, or with `transactionId` links the entry that already recorded it.',
  request: {
    params: recurringDateParamSchema,
    ...body(logRecurringBodySchema),
  },
  responses: {
    201: json(loggedRecurringSchema, 'The entry that logs the date.'),
    400: problemResponse(
      'The request is invalid, or nothing is due that day (`not_a_due_date`).',
    ),
    ...signedIn,
    404: notFound,
    409: problemResponse(
      'The date is logged or skipped already (`recurring_already_logged`, `recurring_skipped`), the account is archived (`account_archived`), or the entry does not fit (`recurring_entry_not_fit`).',
    ),
  },
});

const skipRoute = createRoute({
  method: 'post',
  path: '/v1/recurring/{id}/dates/{dueOn}/skip',
  tags,
  summary: 'Skip a due date',
  request: { params: recurringDateParamSchema },
  responses: {
    204: { description: 'Skipped.' },
    400: problemResponse('Nothing is due that day (`not_a_due_date`).'),
    ...signedIn,
    404: notFound,
    409: problemResponse('The date is logged or skipped already.'),
  },
});

const reopenRoute = createRoute({
  method: 'delete',
  path: '/v1/recurring/{id}/dates/{dueOn}',
  tags,
  summary: 'Take back a skip, or unlink the entry',
  description:
    'The entry stays. The date waits for the user again and is never auto-posted.',
  request: { params: recurringDateParamSchema },
  responses: {
    204: { description: 'Open again.' },
    ...signedIn,
    404: problemResponse(
      'There is no such repeating entry, or the date is not handled.',
    ),
  },
});

export function registerRecurringRoutes(
  app: OpenAPIHono<AppEnv>,
  deps: AppDeps,
): void {
  const { db, now } = deps;
  app.use('/v1/recurring', requireUser(deps));
  app.use('/v1/recurring/*', requireUser(deps));

  app.openapi(listRoute, async (c) =>
    c.json(
      { recurring: await listRecurring(db, c.get('user').id, now()) },
      200,
    ),
  );

  app.openapi(createRouteDef, async (c) =>
    c.json(
      await createRecurring(db, c.get('user').id, c.req.valid('json'), now()),
      201,
    ),
  );

  app.openapi(previewRoute, async (c) =>
    c.json(
      await previewRecurringSchedule(
        db,
        c.get('user').id,
        c.req.valid('json'),
        now(),
      ),
      200,
    ),
  );

  app.openapi(updateRoute, async (c) =>
    c.json(
      await updateRecurring(
        db,
        c.get('user').id,
        c.req.valid('param').id,
        c.req.valid('json'),
        now(),
      ),
      200,
    ),
  );

  app.openapi(deleteRouteDef, async (c) => {
    await deleteRecurring(db, c.get('user').id, c.req.valid('param').id);
    return c.body(null, 204);
  });

  app.openapi(logRoute, async (c) => {
    const { id, dueOn } = c.req.valid('param');
    const transactionId = await logRecurring(
      db,
      c.get('user').id,
      id,
      dueOn,
      c.req.valid('json'),
      now(),
    );
    return c.json({ transactionId }, 201);
  });

  app.openapi(skipRoute, async (c) => {
    const { id, dueOn } = c.req.valid('param');
    await skipRecurring(db, c.get('user').id, id, dueOn, now());
    return c.body(null, 204);
  });

  app.openapi(reopenRoute, async (c) => {
    const { id, dueOn } = c.req.valid('param');
    await reopenRecurring(db, c.get('user').id, id, dueOn, now());
    return c.body(null, 204);
  });
}
