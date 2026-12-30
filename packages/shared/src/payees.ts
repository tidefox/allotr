import { z } from 'zod';
import { localDateSchema } from './dates.ts';
import { currencyCodeSchema, moneySchema } from './money/schemas.ts';

// Payees (ADR 0044): who was paid, or who paid, as records apart from an
// entry's note; and top payees for a period (docs/ui.md §8 item 4).

/** A name as it is stored and shown: NFKC, trimmed, single spaces. */
export function tidyName(text: string): string {
  return text.normalize('NFKC').trim().replace(/\s+/gu, ' ');
}

/**
 * The key two spellings share when they name the same thing, for payee names
 * and for notes: tidied, case ignored. Null for a missing or blank text.
 */
export function spellingKey(text: string | null): string | null {
  const tidy = tidyName(text ?? '');
  return tidy === '' ? null : tidy.toLowerCase();
}

const id = z.string().min(1).max(64);

/** A payee name as an entry or a request gives it. */
export const payeeNameSchema = z
  .string()
  .max(100)
  .refine((name) => tidyName(name) !== '', { error: 'Give the payee a name' })
  .transform(tidyName);

/** The payee of an entry: its name now, following renames and merges. */
export const entryPayeeSchema = z.object({ id, name: z.string() });
export type EntryPayee = z.infer<typeof entryPayeeSchema>;

export const payeeSchema = z.object({
  id,
  name: z.string(),
  /** Offered for a new expense with this payee. */
  expenseCategoryId: id.nullable(),
  /** Offered for new income from this payee. */
  incomeCategoryId: id.nullable(),
  /** The category of its latest expense, offered when there is no default. */
  lastExpenseCategoryId: id.nullable(),
  lastIncomeCategoryId: id.nullable(),
  /** Left out of suggestions. Using it again brings it back. */
  archived: z.boolean(),
  /** Entries (undone ones too) name it, so it cannot be deleted. */
  inUse: z.boolean(),
});
export type PayeeView = z.infer<typeof payeeSchema>;

/** Payees by name; merged ones are left out. */
export const payeeListSchema = z.object({ payees: z.array(payeeSchema) });

export const listPayeesQuerySchema = z.object({
  includeArchived: z.stringbool().optional(),
});

export const createPayeeBodySchema = z.object({
  name: payeeNameSchema,
  expenseCategoryId: id.optional(),
  incomeCategoryId: id.optional(),
});
export type CreatePayeeBody = z.infer<typeof createPayeeBodySchema>;

export const updatePayeeBodySchema = z.object({
  name: payeeNameSchema.optional(),
  /** Null removes the default. */
  expenseCategoryId: id.nullable().optional(),
  incomeCategoryId: id.nullable().optional(),
  archived: z.boolean().optional(),
});
export type UpdatePayeeBody = z.infer<typeof updatePayeeBodySchema>;

export const deletePayeeQuerySchema = z.object({
  /** Merge it into this payee instead of deleting it. */
  mergeInto: id.optional(),
});

/**
 * The same period parameters as the category report, plus a limit.
 */
export const payeeReportQuerySchema = z.object({
  /** `cycle` (the default) follows paydays; `month` is a calendar month. */
  period: z.enum(['cycle', 'month']).default('cycle'),
  /** For `cycle`: the day the cycle opened. Defaults to the open cycle. */
  cycle: localDateSchema.optional(),
  /** For `month`: `YYYY-MM`. Defaults to the current month. */
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
    .optional(),
  /** How many payees to list per currency. */
  limit: z.coerce.number().int().min(1).max(100).default(10),
});

const payeeTotalSchema = z.object({
  payeeId: id,
  payee: z.string(),
  /** Entries, not postings. */
  count: z.number().int().min(1),
  total: moneySchema,
});

const currencyPayeesSchema = z.object({
  currency: currencyCodeSchema,
  /** Net spending of every entry in the period, named or not, listed or not. */
  total: moneySchema,
  /** Largest total first, then count, then name. */
  payees: z.array(payeeTotalSchema),
  /** Payees with spending that did not fit in `limit`. */
  more: z.number().int().min(0),
  /** Entries without a payee; null when there were none. */
  unnamed: z
    .object({ count: z.number().int().min(1), total: moneySchema })
    .nullable(),
});

/**
 * Top payees for a period, each currency ranked on its own: nothing is
 * converted or added across currencies. Currencies are in code order.
 */
export const payeeReportSchema = z.object({
  period: z.enum(['cycle', 'month']),
  from: localDateSchema,
  to: localDateSchema,
  currencies: z.array(currencyPayeesSchema),
});
export type PayeeReportView = z.infer<typeof payeeReportSchema>;
