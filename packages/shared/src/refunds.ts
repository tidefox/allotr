import { z } from 'zod';
import { localDateSchema } from './dates.ts';

// Refunds (ADR 0045, docs/domain.md "Refunds"): money back for a purchase.
// What an entry shows lives here, apart from the request schemas, because
// the entry schema in ledger.ts includes it.

const idSchema = z.string().min(1).max(64);

/** The purchase a refund entry gives money back for. */
export const refundOfSchema = z.object({
  purchaseId: idSchema,
  /** The purchase's day, note, payee and categories, to name it. */
  occurredOn: localDateSchema,
  note: z.string().nullable(),
  payee: z.string().nullable(),
  categoryIds: z.array(idSchema),
  /** The refund was an income entry before: it can be unlinked. */
  canUnlink: z.boolean(),
});
export type RefundOfView = z.infer<typeof refundOfSchema>;
