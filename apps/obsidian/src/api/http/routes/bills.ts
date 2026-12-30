import {
  billCandidatesQuerySchema,
  billCandidatesSchema,
  billListSchema,
  billMatchListSchema,
  createBillDismissalBodySchema,
  unpayBillQuerySchema,
  billPaymentParamSchema,
  billSchedulePreviewBodySchema,
  billSchedulePreviewSchema,
  billSchema,
  combinedBillPaymentSchema,
  createBillBodySchema,
  createCombinedBillPaymentBodySchema,
  createBillPaymentBodySchema,
  createBillSkipBodySchema,
  idParamSchema,
  updateBillBodySchema,
} from '@allotr/shared';
import { createRoute, type OpenAPIHono } from '@hono/zod-openapi';
import {
  billCandidates,
  dismissBillMatch,
  listBillMatches,
  createBill,
  deleteBill,
  getBill,
  listBills,
  payBill,
  payBills,
  previewBillSchedule,
  settleBill,
  skipBill,
  unpayBill,
  unskipBill,
  updateBill,
} from '@allotr/store';
import type { AppDeps, AppEnv } from '../env.ts';
import { requireUser } from '../guards.ts';
import {
  forbidden,
  json,
  problemResponse,
  unauthenticated,
} from '../openapi.ts';

// Bills, only as far as the reserve in today's figures needs them
// (docs/domain.md "Daily usable"), and recording their payments.

const tags = ['Bills'];
const invalid = problemResponse('The request is invalid.');
const notFound = problemResponse('There is no such bill.');
const signedIn = { 401: unauthenticated, 403: forbidden };

const listRoute = createRoute({
  method: 'get',
  path: '/v1/bills',
  tags,
  summary: 'List bills',
  responses: { 200: json(billListSchema, 'Every bill.'), ...signedIn },
});

const createRouteDef = createRoute({
  method: 'post',
  path: '/v1/bills',
  tags,
  summary: 'Add a bill',
  description:
    'Give `dueDay` for a bill due every month on that day, or `schedule` for any rhythm from a first due date. Each active bill due in the cycle is reserved from the day the cycle opens until it is marked paid or skipped; an open due date stays reserved in later cycles. A bill with a `price` in another currency reserves `amount` until a payment records what it took, then what its latest payment took.',
  request: {
    body: {
      content: { 'application/json': { schema: createBillBodySchema } },
    },
  },
  responses: {
    201: json(billSchema, 'The new bill.'),
    400: problemResponse(
      "The request is invalid, the amount is not in the account's currency (`currency_mismatch`), the price is (`price_same_currency`), or the category is not an expense category (`invalid_category`).",
    ),
    ...signedIn,
    404: problemResponse('There is no such account.'),
    409: problemResponse('The account is archived (`account_archived`).'),
  },
});

const previewRoute = createRoute({
  method: 'post',
  path: '/v1/bills/schedule-preview',
  tags,
  summary: 'The next due date a schedule would give',
  description:
    'For a new bill, or for the change of `billId` as saving it would make it. Writes nothing.',
  request: {
    body: {
      content: {
        'application/json': { schema: billSchedulePreviewBodySchema },
      },
    },
  },
  responses: {
    200: json(billSchedulePreviewSchema, 'The next due date.'),
    400: invalid,
    ...signedIn,
    404: notFound,
  },
});

const matchesRoute = createRoute({
  method: 'get',
  path: '/v1/bills/matches',
  tags,
  summary: 'Logged expenses that look like bill payments',
  description:
    'At most one for each entry and each open due date. Nothing is linked: confirm one with `POST /v1/bills/{id}/payments`, or turn it down.',
  responses: {
    200: json(billMatchListSchema, 'The suggestions.'),
    ...signedIn,
  },
});

const candidatesRoute = createRoute({
  method: 'get',
  path: '/v1/bills/{id}/candidates',
  tags,
  summary: 'Entries that can pay a due date',
  request: { params: idParamSchema, query: billCandidatesQuerySchema },
  responses: {
    200: json(billCandidatesSchema, 'The likely ones and others.'),
    400: invalid,
    ...signedIn,
    404: problemResponse(
      'There is no such open due date (`open_due_date_not_found`).',
    ),
  },
});

const dismissRoute = createRoute({
  method: 'post',
  path: '/v1/bills/{id}/dismissals',
  tags,
  summary: 'Turn a suggestion down',
  description:
    'The entry is not suggested for that due date again. It can still be linked.',
  request: {
    params: idParamSchema,
    body: {
      content: {
        'application/json': { schema: createBillDismissalBodySchema },
      },
    },
  },
  responses: {
    204: { description: 'Remembered.' },
    400: invalid,
    ...signedIn,
    404: problemResponse('There is no such bill or entry.'),
  },
});

const getRoute = createRoute({
  method: 'get',
  path: '/v1/bills/{id}',
  tags,
  summary: 'One bill',
  request: { params: idParamSchema },
  responses: { 200: json(billSchema, 'The bill.'), ...signedIn, 404: notFound },
});

const updateRoute = createRoute({
  method: 'patch',
  path: '/v1/bills/{id}',
  tags,
  summary: 'Change a bill',
  description:
    'An inactive bill is no longer reserved. Resuming one starts the carry-over again today: open due dates of earlier cycles are dropped. A new `dueDay` or `schedule` keeps the due dates up to today, and any already paid or skipped, as they were and holds from then on. `accountId` moves the bill to another open account; its currency must match the amount and differ from the price. `price: null` removes the price.',
  request: {
    params: idParamSchema,
    body: {
      content: { 'application/json': { schema: updateBillBodySchema } },
    },
  },
  responses: {
    200: json(billSchema, 'The bill after the change.'),
    400: problemResponse(
      'The request is invalid, or `dueDay` was given for a weekly bill (`not_monthly`).',
    ),
    ...signedIn,
    404: notFound,
  },
});

const deleteRouteDef = createRoute({
  method: 'delete',
  path: '/v1/bills/{id}',
  tags,
  summary: 'Delete a bill',
  description: 'Removes the bill and its payment marks. Entries stay.',
  request: { params: idParamSchema },
  responses: { 204: { description: 'Deleted.' }, ...signedIn, 404: notFound },
});

const payRoute = createRoute({
  method: 'post',
  path: '/v1/bills/{id}/payments',
  tags,
  summary: 'Mark a due date paid',
  description:
    "Releases the reserve for that due date from `paidOn`, or, with `part`, as much of it as is paid. A payment without `part` settles the due date whatever its amount. Give `paid` to record the payment: an expense of that amount from the bill's account, dated `paidOn` (today when omitted), with the bill's price (or `price`) and category (or `categoryId`). Or link the entry that already paid it with `transactionId`: one in effect that took money out of the bill's account and pays no other due date; `paidOn` is then the entry's date when omitted.",
  request: {
    params: idParamSchema,
    body: {
      content: { 'application/json': { schema: createBillPaymentBodySchema } },
    },
  },
  responses: {
    201: json(billSchema, 'The bill with the payment.'),
    400: problemResponse(
      "The request is invalid, the bill is not due that day (`not_a_due_date`), `paid` is not in the account's currency (`currency_mismatch`), there is no category to record it under (`category_required`), or the linked entry took nothing from the bill's account (`not_a_bill_payment`).",
    ),
    ...signedIn,
    404: problemResponse('There is no such bill or entry.'),
    409: problemResponse(
      'That due date is already paid (`bill_already_paid`) or skipped (`bill_skipped`), or the linked entry was undone (`transaction_undone`) or already pays a bill (`transaction_already_linked`).',
    ),
  },
});

const payCombinedRoute = createRoute({
  method: 'post',
  path: '/v1/bill-payments',
  tags,
  summary: 'Pay several due dates with one entry',
  description:
    'One expense that pays several due dates, of bills paid from one account. Without `transactionId` it records the entry, with a line per bill category; with it, it links an entry already recorded, whose categories stay, and the amounts must add up to what it took from the account. Each line settles its due date unless it says `part`.',
  request: {
    body: {
      content: {
        'application/json': { schema: createCombinedBillPaymentBodySchema },
      },
    },
  },
  responses: {
    201: json(combinedBillPaymentSchema, 'The entry and the bills it paid.'),
    400: problemResponse(
      "The request is invalid, a bill is not due that day (`not_a_due_date`), an amount is not in the account's currency (`currency_mismatch`), the bills are paid from different accounts (`bills_different_accounts`), the amounts do not add up to the linked entry (`amounts_do_not_match`), a bill has no category (`category_required`), or the entry took nothing from the account (`not_a_bill_payment`).",
    ),
    ...signedIn,
    404: problemResponse('There is no such bill or entry.'),
    409: problemResponse(
      'A due date is already paid (`bill_already_paid`) or skipped (`bill_skipped`), or the linked entry was undone (`transaction_undone`) or already pays a bill (`transaction_already_linked`).',
    ),
  },
});

const settleRoute = createRoute({
  method: 'post',
  path: '/v1/bills/{id}/payments/{dueOn}/settle',
  tags,
  summary: 'Settle a part-paid due date as it stands',
  description:
    'What the parts paid is what the due date took; nothing more of it is reserved. Undoing a part later opens that much again.',
  request: { params: billPaymentParamSchema },
  responses: {
    200: json(billSchema, 'The bill with the due date settled.'),
    400: invalid,
    ...signedIn,
    404: notFound,
    409: problemResponse(
      'That due date is paid already (`bill_already_paid`), or nothing was paid toward it (`bill_not_part_paid`).',
    ),
  },
});

const unpayRoute = createRoute({
  method: 'delete',
  path: '/v1/bills/{id}/payments/{dueOn}',
  tags,
  summary: 'Undo a payment mark',
  description:
    'The due date is reserved again. With `transactionId`, only what that entry paid is undone. An entry that paid several due dates opens all of them. An entry recorded with the mark is undone with it, unless `keepEntry` is `true`; a linked entry stays. An entry that stays is not suggested for those due dates again.',
  request: { params: billPaymentParamSchema, query: unpayBillQuerySchema },
  responses: {
    200: json(billSchema, 'The bill without the payment.'),
    400: invalid,
    ...signedIn,
    404: problemResponse(
      'There is no such bill, or that due date is not paid.',
    ),
  },
});

const skipRoute = createRoute({
  method: 'post',
  path: '/v1/bills/{id}/skips',
  tags,
  summary: 'Skip a due date',
  description:
    'For a due date that will not be paid: its reserve is released from today and it is no longer due. It is not a payment.',
  request: {
    params: idParamSchema,
    body: {
      content: { 'application/json': { schema: createBillSkipBodySchema } },
    },
  },
  responses: {
    201: json(billSchema, 'The bill with the skip.'),
    400: problemResponse(
      'The request is invalid, or the bill is not due that day (`not_a_due_date`).',
    ),
    ...signedIn,
    404: notFound,
    409: problemResponse(
      'That due date is already paid (`bill_already_paid`), part-paid (`bill_part_paid`) or skipped (`bill_already_skipped`).',
    ),
  },
});

const unskipRoute = createRoute({
  method: 'delete',
  path: '/v1/bills/{id}/skips/{dueOn}',
  tags,
  summary: 'Take a skip back',
  description: 'The due date is reserved again.',
  request: { params: billPaymentParamSchema },
  responses: {
    200: json(billSchema, 'The bill without the skip.'),
    400: invalid,
    ...signedIn,
    404: problemResponse(
      'There is no such bill, or that due date is not skipped.',
    ),
  },
});

export function registerBillRoutes(
  app: OpenAPIHono<AppEnv>,
  deps: AppDeps,
): void {
  const { db, now } = deps;
  app.use('/v1/bills', requireUser(deps));
  app.use('/v1/bills/*', requireUser(deps));
  app.use('/v1/bill-payments', requireUser(deps));

  app.openapi(listRoute, async (c) =>
    c.json({ bills: await listBills(db, c.get('user').id, now()) }, 200),
  );

  app.openapi(createRouteDef, async (c) =>
    c.json(
      await createBill(db, c.get('user').id, c.req.valid('json'), now()),
      201,
    ),
  );

  app.openapi(previewRoute, async (c) =>
    c.json(
      await previewBillSchedule(
        db,
        c.get('user').id,
        c.req.valid('json'),
        now(),
      ),
      200,
    ),
  );

  app.openapi(matchesRoute, async (c) =>
    c.json(
      { matches: await listBillMatches(db, c.get('user').id, now()) },
      200,
    ),
  );

  app.openapi(candidatesRoute, async (c) =>
    c.json(
      await billCandidates(
        db,
        c.get('user').id,
        c.req.valid('param').id,
        c.req.valid('query').dueOn,
        now(),
      ),
      200,
    ),
  );

  app.openapi(dismissRoute, async (c) => {
    await dismissBillMatch(
      db,
      c.get('user').id,
      c.req.valid('param').id,
      c.req.valid('json'),
      now(),
    );
    return c.body(null, 204);
  });

  app.openapi(getRoute, async (c) =>
    c.json(
      await getBill(db, c.get('user').id, c.req.valid('param').id, now()),
      200,
    ),
  );

  app.openapi(updateRoute, async (c) =>
    c.json(
      await updateBill(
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
    await deleteBill(db, c.get('user').id, c.req.valid('param').id);
    return c.body(null, 204);
  });

  app.openapi(payRoute, async (c) =>
    c.json(
      await payBill(
        db,
        c.get('user').id,
        c.req.valid('param').id,
        c.req.valid('json'),
        now(),
      ),
      201,
    ),
  );

  app.openapi(payCombinedRoute, async (c) =>
    c.json(
      await payBills(db, c.get('user').id, c.req.valid('json'), now()),
      201,
    ),
  );

  app.openapi(settleRoute, async (c) => {
    const { id, dueOn } = c.req.valid('param');
    return c.json(
      await settleBill(db, c.get('user').id, id, dueOn, now()),
      200,
    );
  });

  app.openapi(unpayRoute, async (c) => {
    const { id, dueOn } = c.req.valid('param');
    const { keepEntry, transactionId } = c.req.valid('query');
    return c.json(
      await unpayBill(
        db,
        c.get('user').id,
        id,
        dueOn,
        now(),
        keepEntry === 'true',
        transactionId,
      ),
      200,
    );
  });

  app.openapi(skipRoute, async (c) =>
    c.json(
      await skipBill(
        db,
        c.get('user').id,
        c.req.valid('param').id,
        c.req.valid('json').dueOn,
        now(),
      ),
      201,
    ),
  );

  app.openapi(unskipRoute, async (c) => {
    const { id, dueOn } = c.req.valid('param');
    return c.json(
      await unskipBill(db, c.get('user').id, id, dueOn, now()),
      200,
    );
  });
}
