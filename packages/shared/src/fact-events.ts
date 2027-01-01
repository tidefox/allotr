import { z } from 'zod';
import { localDateSchema, localTimeSchema } from './dates.ts';
import { fundingSchema } from './ledger.ts';
import { currencyCodeSchema, rateSchema } from './money/schemas.ts';

// Payloads of the append-only facts (ADR 0033): an entry with its postings,
// the reversal of an entry, the replacement an edit records and the tags on
// an entry. Each carries the whole fact, postings included, and nothing is
// recomputed on read. Field names are the table columns in camelCase
// (docs/domain.md "Events" lists what is left out and why).

// Version 2 added `payeeId` (ADR 0044) and version 3 the refund, an expense
// with negative category legs (ADR 0045). An event carries the oldest version
// that can hold it, so a ledger that uses neither stays readable by builds
// that know only version 1 (ADR 0035). Version 4 added `spread` on a posting
// (ADR 0054).
export const factSchemaVersion = 4;

function isRefundPayload(payload: object): boolean {
  const entry = payload as Partial<Pick<FactTransaction, 'kind' | 'postings'>>;
  return (
    entry.kind === 'expense' &&
    (entry.postings ?? []).some(
      (p) => p.categoryId !== null && p.amountMinor < 0,
    )
  );
}

/** The schema number an event with this payload is written with. */
export function factSchemaOf(payload: object): number {
  // A build before spread spending would count it all against its own day.
  if (
    (payload as Partial<Pick<FactTransaction, 'postings'>>).postings?.some(
      (p) => p.spread === true,
    ) === true
  ) {
    return 4;
  }
  // A build before refunds would add one to its figures but could not tell
  // what it is: editing it there would turn money back into money spent.
  if (isRefundPayload(payload)) return 3;
  return 'payeeId' in payload && payload.payeeId !== undefined ? 2 : 1;
}

export const factEventTypes = {
  /** An entry that is not a reversal. */
  recorded: 'transaction.recorded',
  /** The undo of an entry; its `reversesId` is set. */
  reversed: 'transaction.reversed',
  /** An edit took one entry's place with another. */
  replaced: 'transaction.replaced',
  /** The tags an entry was created with. */
  tagged: 'transaction.tagged',
} as const;

export type FactEventType =
  (typeof factEventTypes)[keyof typeof factEventTypes];

const idSchema = z.string().min(1).max(64);
const instantSchema = z.string().min(1).max(40);

export const factPostingSchema = z.object({
  id: idSchema,
  accountId: idSchema,
  /** Signed integer in the currency's minor unit; never zero. */
  amountMinor: z.int().refine((value) => value !== 0, {
    error: 'A posting is never zero',
  }),
  currency: currencyCodeSchema,
  categoryId: idSchema.nullable(),
  /** Schema 4: absent, not false, on a posting that is not spread. */
  spread: z.literal(true).optional(),
});

export const factTransactionSchema = z.object({
  id: idSchema,
  kind: z.enum([
    'expense',
    'income',
    'transfer',
    'opening',
    'write_off',
    'budget_switch',
    'reversal',
  ]),
  occurredOn: localDateSchema,
  occurredTime: localTimeSchema.nullable(),
  /** The instant it was recorded, as an ISO 8601 string in UTC. */
  createdAt: instantSchema,
  source: z.enum(['api', 'import', 'system']),
  client: z.enum(['web', 'chat']).nullable(),
  categoryId: idSchema.nullable(),
  note: z.string().nullable(),
  /** Schema 2: absent, not null, on an entry without a payee. */
  payeeId: idSchema.optional(),
  funding: fundingSchema,
  reversesId: idSchema.nullable(),
  idempotencyKey: z.string().nullable(),
  /** Exact decimal: units of the received currency per unit sent. */
  impliedRate: rateSchema.nullable(),
  switchAccountId: idSchema.nullable(),
  switchBudgetGroup: z.enum(['on', 'off']).nullable(),
  /** In posting order; a posting's position is its index. */
  postings: z.array(factPostingSchema).max(1000),
});

export type FactPosting = z.infer<typeof factPostingSchema>;
export type FactTransaction = z.infer<typeof factTransactionSchema>;

export const reversedPayloadSchema = factTransactionSchema.refine(
  (value) => value.kind === 'reversal' && value.reversesId !== null,
  { error: 'A reversal says which entry it undoes' },
);

export const recordedPayloadSchema = factTransactionSchema.refine(
  (value) => value.kind !== 'reversal' && value.reversesId === null,
  { error: 'Only a reversal event carries a reversal' },
);

export const replacedPayloadSchema = z.object({
  originalId: idSchema,
  replacementId: idSchema,
  /**
   * The reversal written in the same edit, so a merge that holds that
   * reversal back holds this replacement back with it (ADR 0033). Not a
   * table column.
   */
  reversalId: idSchema,
});

export const taggedPayloadSchema = z.object({
  transactionId: idSchema,
  tagIds: z.array(idSchema).min(1).max(100),
});

export const factPayloadSchemas = {
  [factEventTypes.recorded]: recordedPayloadSchema,
  [factEventTypes.reversed]: reversedPayloadSchema,
  [factEventTypes.replaced]: replacedPayloadSchema,
  [factEventTypes.tagged]: taggedPayloadSchema,
} as const;
