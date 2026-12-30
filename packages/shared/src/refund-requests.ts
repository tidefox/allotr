import { z } from 'zod';
import { localDateSchema, localTimeSchema } from './dates.ts';
import { splitLineSchema, transactionSchema } from './ledger.ts';
import { moneySchema } from './money/schemas.ts';

const idSchema = z.string().min(1).max(64);

const positiveMoney = moneySchema.refine((m) => m.amountMinor > 0, {
  error: 'The amount must be greater than zero',
});

const refundFields = {
  /** What came back; all that is left to refund when omitted. */
  amount: positiveMoney.optional(),
  /** The day the money came back; today when omitted. */
  occurredOn: localDateSchema.optional(),
  /** The account it came back to; the one that paid when omitted. */
  accountId: idSchema.optional(),
  note: z.string().trim().max(500).optional(),
  occurredTime: localTimeSchema.optional(),
  tagIds: z.array(idSchema).max(20).optional(),
  /**
   * How much of it each category of a split purchase takes. Shared in
   * proportion to what is left on each when omitted.
   */
  lines: z.array(splitLineSchema).min(1).max(20).optional(),
};

export const createRefundBodySchema = z.object({
  /** The expense the money comes back for. */
  purchaseId: idSchema,
  ...refundFields,
});
export type CreateRefundBody = z.infer<typeof createRefundBodySchema>;

/** An edit of a refund; what is left out is kept, an empty note clears it. */
export const editRefundBodySchema = z.object(refundFields);
export type EditRefundBody = z.infer<typeof editRefundBodySchema>;

export const linkRefundBodySchema = z.object({
  /** The expense the income gave money back for. */
  purchaseId: idSchema,
  /** The income entry that becomes its refund. */
  incomeId: idSchema,
});
export type LinkRefundBody = z.infer<typeof linkRefundBodySchema>;

export const refundResultSchema = z.object({
  /** The refund, or after unlinking the income, as it is now. */
  transaction: transactionSchema,
});

export const entryRefundsSchema = z.object({
  /** The entry asked about. */
  transactionId: idSchema,
  /** A new refund can be recorded now. */
  refundable: z.boolean(),
  /** The user's own cost of the purchase; null when it is not one. */
  cost: moneySchema.nullable(),
  refunded: moneySchema.nullable(),
  /** What can still be refunded. */
  remaining: moneySchema.nullable(),
  /** The account that paid. */
  accountId: idSchema.nullable(),
  /** The refunds that stand, oldest first. */
  refunds: z.array(
    z.object({
      id: idSchema,
      occurredOn: localDateSchema,
      amount: moneySchema,
    }),
  ),
});
export type EntryRefundsView = z.infer<typeof entryRefundsSchema>;

export const refundCandidatesSchema = z.object({
  /** The income entry asked about. */
  transactionId: idSchema,
  /**
   * Purchases it can be the refund of: in the same currency, on or before its
   * day, with at least its amount left to refund. Newest first.
   */
  candidates: z.array(
    z.object({ transaction: transactionSchema, remaining: moneySchema }),
  ),
});
export type RefundCandidatesView = z.infer<typeof refundCandidatesSchema>;
