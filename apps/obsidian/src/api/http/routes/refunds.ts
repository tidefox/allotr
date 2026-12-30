import {
  createRefundBodySchema,
  editRefundBodySchema,
  entryRefundsSchema,
  idempotencyHeaderSchema,
  idParamSchema,
  linkRefundBodySchema,
  refundCandidatesSchema,
  refundResultSchema,
} from '@allotr/shared';
import { createRoute, type OpenAPIHono } from '@hono/zod-openapi';
import {
  createRefund,
  editRefund,
  entryRefunds,
  linkRefund,
  refundCandidates,
  unlinkRefund,
} from '@allotr/store';
import type { AppDeps, AppEnv } from '../env.ts';
import { requireUser } from '../guards.ts';
import {
  forbidden,
  json,
  problemResponse,
  unauthenticated,
} from '../openapi.ts';

// Refunds (ADR 0045): money back for a purchase, recorded as an entry that
// lowers what the purchase's categories spent on its own day. A refund shows
// its purchase as `refundOf`; it is deleted and restored like any entry.

const tags = ['Refunds'];
const signedIn = { 401: unauthenticated, 403: forbidden };
const invalid = problemResponse('The request is invalid.');
const refused = problemResponse(
  'Refused; the problem code says why, such as `refund_too_much`, `refund_currency`, `refund_before_purchase` or `purchase_not_expense`.',
);
const body = <T>(schema: T) => ({
  content: { 'application/json': { schema } },
});

const createRouteDef = createRoute({
  method: 'post',
  path: '/v1/refunds',
  tags,
  summary: 'Record a refund of a purchase',
  description:
    'Without an amount, all that is left; without a day, today; without an account, the one that paid. Refunds of one purchase never add up to more than its own cost. With an `Idempotency-Key` header, a repeat returns the entry the key first created (200).',
  request: {
    headers: idempotencyHeaderSchema,
    body: body(createRefundBodySchema),
  },
  responses: {
    200: json(refundResultSchema, 'The refund this key created earlier.'),
    201: json(refundResultSchema, 'The new refund.'),
    400: invalid,
    ...signedIn,
    404: problemResponse('There is no such purchase or account.'),
    422: refused,
  },
});

const editRouteDef = createRoute({
  method: 'post',
  path: '/v1/refunds/{id}/edit',
  tags,
  summary: 'Edit a refund',
  description:
    'Records a new version and reverses the old one, as any edit does. What the request leaves out is kept.',
  request: { params: idParamSchema, body: body(editRefundBodySchema) },
  responses: {
    201: json(refundResultSchema, 'The new version.'),
    400: invalid,
    ...signedIn,
    404: problemResponse('There is no such refund.'),
    422: refused,
  },
});

const linkRouteDef = createRoute({
  method: 'post',
  path: '/v1/refunds/link',
  tags,
  summary: 'Link an income entry as the refund of a purchase',
  description:
    'The income is replaced by a refund of the same amount, day, account, note and tags, so balances do not move.',
  request: { body: body(linkRefundBodySchema) },
  responses: {
    201: json(refundResultSchema, 'The refund.'),
    400: invalid,
    ...signedIn,
    404: problemResponse('There is no such entry.'),
    422: refused,
  },
});

const unlinkRouteDef = createRoute({
  method: 'post',
  path: '/v1/refunds/{id}/unlink',
  tags,
  summary: 'Turn a linked refund back into income',
  request: { params: idParamSchema },
  responses: {
    201: json(refundResultSchema, 'The income entry.'),
    ...signedIn,
    404: problemResponse('There is no such refund.'),
    409: problemResponse(
      'The refund was never an income entry (code `refund_not_unlinkable`).',
    ),
  },
});

const ofEntryRouteDef = createRoute({
  method: 'get',
  path: '/v1/transactions/{id}/refunds',
  tags,
  summary: 'What a purchase was refunded, and what can still be',
  request: { params: idParamSchema },
  responses: {
    200: json(entryRefundsSchema, 'The refunds.'),
    ...signedIn,
    404: problemResponse('There is no such entry.'),
  },
});

const candidatesRouteDef = createRoute({
  method: 'get',
  path: '/v1/transactions/{id}/refund-candidates',
  tags,
  summary: 'Purchases an income entry can be linked to',
  request: { params: idParamSchema },
  responses: {
    200: json(refundCandidatesSchema, 'The candidates.'),
    ...signedIn,
    404: problemResponse('There is no such entry.'),
  },
});

export function registerRefundRoutes(
  app: OpenAPIHono<AppEnv>,
  deps: AppDeps,
): void {
  const { db, now } = deps;
  app.use('/v1/refunds', requireUser(deps));
  app.use('/v1/refunds/*', requireUser(deps));

  app.openapi(createRouteDef, async (c) => {
    const { transaction, replayed } = await createRefund(
      db,
      c.get('user').id,
      c.req.valid('json'),
      c.req.valid('header')['idempotency-key'],
      now(),
    );
    return replayed
      ? c.json({ transaction }, 200)
      : c.json({ transaction }, 201);
  });

  app.openapi(linkRouteDef, async (c) =>
    c.json(
      {
        transaction: await linkRefund(
          db,
          c.get('user').id,
          c.req.valid('json'),
          now(),
        ),
      },
      201,
    ),
  );

  app.openapi(editRouteDef, async (c) =>
    c.json(
      {
        transaction: await editRefund(
          db,
          c.get('user').id,
          c.req.valid('param').id,
          c.req.valid('json'),
          now(),
        ),
      },
      201,
    ),
  );

  app.openapi(unlinkRouteDef, async (c) =>
    c.json(
      {
        transaction: await unlinkRefund(
          db,
          c.get('user').id,
          c.req.valid('param').id,
          now(),
        ),
      },
      201,
    ),
  );

  app.openapi(ofEntryRouteDef, async (c) =>
    c.json(
      await entryRefunds(db, c.get('user').id, c.req.valid('param').id),
      200,
    ),
  );

  app.openapi(candidatesRouteDef, async (c) =>
    c.json(
      await refundCandidates(db, c.get('user').id, c.req.valid('param').id),
      200,
    ),
  );
}
