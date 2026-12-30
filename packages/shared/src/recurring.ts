import { z } from 'zod';
import { localDateSchema } from './dates.ts';
import { moneySchema } from './money/schemas.ts';
import { payeeNameSchema } from './payees.ts';
import { billScheduleInputSchema, billScheduleViewSchema } from './schedule.ts';

// Repeating income and transfers (docs/domain.md "Recurring entries", ADR
// 0048). A recurring entry is a template and a schedule; it is never money.

const idSchema = z.string().min(1).max(64);
const noteSchema = z.string().trim().min(1).max(500);
const tagIdsSchema = z.array(idSchema).max(20);
const positiveMoney = moneySchema.refine((m) => m.amountMinor > 0, {
  error: 'The amount must be greater than zero',
});

export const recurringKindSchema = z.enum(['income', 'transfer']);
export type RecurringKindView = z.infer<typeof recurringKindSchema>;

/**
 * What happens on a due date: ask (`remind`), record it (`auto`) or nothing
 * (`off`, which also means paused).
 */
export const recurringModeSchema = z.enum(['remind', 'auto', 'off']);
export type RecurringMode = z.infer<typeof recurringModeSchema>;

const templateFields = {
  amount: positiveMoney,
  note: noteSchema.optional(),
  tagIds: tagIdsSchema.optional(),
  mode: recurringModeSchema.default('remind'),
  schedule: billScheduleInputSchema,
};

export const createRecurringBodySchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('income'),
    accountId: idSchema,
    categoryId: idSchema,
    payee: payeeNameSchema.optional(),
    ...templateFields,
  }),
  z.strictObject({
    kind: z.literal('transfer'),
    fromAccountId: idSchema,
    toAccountId: idSchema,
    /** What arrives, when the two currencies differ. */
    received: positiveMoney.optional(),
    ...templateFields,
  }),
]);
export type CreateRecurringBody = z.infer<typeof createRecurringBodySchema>;

/** Only what is given changes; the kind never does. */
export const updateRecurringBodySchema = z.strictObject({
  accountId: idSchema.optional(),
  fromAccountId: idSchema.optional(),
  toAccountId: idSchema.optional(),
  amount: positiveMoney.optional(),
  received: positiveMoney.nullable().optional(),
  categoryId: idSchema.optional(),
  note: noteSchema.nullable().optional(),
  payee: payeeNameSchema.nullable().optional(),
  tagIds: tagIdsSchema.optional(),
  mode: recurringModeSchema.optional(),
  schedule: billScheduleInputSchema.optional(),
});
export type UpdateRecurringBody = z.infer<typeof updateRecurringBodySchema>;

/** An entry already in the ledger that looks like a due date's. */
export const recurringMatchSchema = z.object({
  id: idSchema,
  occurredOn: localDateSchema,
  note: z.string().nullable(),
  payee: z.string().nullable(),
  amount: moneySchema,
});
export type RecurringMatchView = z.infer<typeof recurringMatchSchema>;

export const recurringOpenSchema = z.object({
  dueOn: localDateSchema,
  match: recurringMatchSchema.nullable(),
});
export type RecurringOpenView = z.infer<typeof recurringOpenSchema>;

export const recurringSchema = z.object({
  id: idSchema,
  kind: recurringKindSchema,
  mode: recurringModeSchema,
  /** Where income arrives, or where a transfer leaves. */
  accountId: idSchema,
  toAccountId: idSchema.nullable(),
  amount: moneySchema,
  received: moneySchema.nullable(),
  categoryId: idSchema.nullable(),
  note: z.string().nullable(),
  payee: z.string().nullable(),
  tagIds: z.array(idSchema),
  schedule: billScheduleViewSchema,
  /** The next due date not yet logged or skipped; null when off. */
  nextDueOn: localDateSchema.nullable(),
  /**
   * Why nothing is posted by itself: an account is archived (nothing can be
   * recorded), or the category became the paycheck category.
   */
  blocked: z.enum(['account_archived', 'paycheck', 'currencies']).nullable(),
  /** Due dates that wait for the user, oldest first. */
  open: z.array(recurringOpenSchema),
  /** The latest dates logged or skipped, newest first. */
  handled: z.array(
    z.object({
      dueOn: localDateSchema,
      outcome: z.enum(['logged', 'skipped']),
      transactionId: idSchema.nullable(),
      /** Recorded by auto-posting. */
      auto: z.boolean(),
    }),
  ),
  createdAt: z.string(),
});
export type RecurringView = z.infer<typeof recurringSchema>;

export const recurringListSchema = z.object({
  recurring: z.array(recurringSchema),
});
export type RecurringListView = z.infer<typeof recurringListSchema>;

/**
 * Log a due date: link the entry that already recorded it, or record the
 * template, with another amount or day when given.
 */
export const logRecurringBodySchema = z.union([
  z.strictObject({ transactionId: idSchema }),
  z.strictObject({
    amount: positiveMoney.optional(),
    received: positiveMoney.optional(),
    /** The due date when omitted. */
    occurredOn: localDateSchema.optional(),
  }),
]);
export type LogRecurringBody = z.infer<typeof logRecurringBodySchema>;

export const loggedRecurringSchema = z.object({
  transactionId: idSchema,
});

export const recurringDateParamSchema = z.object({
  id: idSchema,
  dueOn: localDateSchema,
});

export const recurringPreviewBodySchema = z.strictObject({
  /** The recurring entry being changed; left out for a new one. */
  recurringId: idSchema.optional(),
  schedule: billScheduleInputSchema,
});
export type RecurringPreviewBody = z.infer<typeof recurringPreviewBodySchema>;

export const recurringPreviewSchema = z.object({
  nextDueOn: localDateSchema.nullable(),
});
