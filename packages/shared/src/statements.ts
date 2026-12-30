import { z } from 'zod';
import { localDateSchema } from './dates.ts';
import { moneySchema } from './money/schemas.ts';

// Importing a bank statement file into one account (docs/domain.md
// "Statement import", ADR 0049). The file is read on the server side only:
// a request carries its bytes and the user's choices, never its rows.

export const statementLimits = {
  /** The file itself, before encoding for the request. */
  bytes: 2 * 1024 * 1024,
  /** Transactions in one file. */
  rows: 5_000,
  /** Characters in one field of a CSV or QIF line. */
  field: 2_000,
  columns: 50,
  /** Unreadable lines listed; the rest are counted. */
  errors: 200,
  /** A note's length (the ledger's limit); longer descriptions are cut. */
  description: 500,
  bankId: 255,
} as const;

/** How far apart a row and a logged entry may be dated and still match. */
export const STATEMENT_MATCH_DAYS = 4;

export const dateOrderSchema = z.enum(['ymd', 'dmy', 'mdy']);
export type DateOrder = z.infer<typeof dateOrderSchema>;

export const decimalMarkSchema = z.enum(['.', ',']);
export type DecimalMark = z.infer<typeof decimalMarkSchema>;

const column = z
  .int()
  .min(0)
  .max(statementLimits.columns - 1);

export const csvAmountSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('signed'), column }),
  z.strictObject({ kind: z.literal('inOut'), in: column, out: column }),
  z.strictObject({
    kind: z.literal('marker'),
    column,
    /** Says debit or credit for each row. */
    marker: column,
  }),
]);
export type CsvAmount = z.infer<typeof csvAmountSchema>;

export const csvMappingSchema = z.strictObject({
  hasHeader: z.boolean(),
  date: column,
  description: column.nullable(),
  amount: csvAmountSchema,
  currency: column.nullable(),
  /** A signed amount column where money out is positive. */
  flip: z.boolean(),
});
export type CsvMapping = z.infer<typeof csvMappingSchema>;

/** One transaction of a file, as the parsers give it. */
export const statementRowSchema = z.strictObject({
  /** The line of the file it starts on, from 1. */
  line: z.int().min(1),
  date: localDateSchema,
  /** Signed: money into the account is positive. */
  amount: moneySchema,
  description: z.string().max(statementLimits.description),
  /** The bank's own id (OFX FITID). */
  bankId: z.string().min(1).max(statementLimits.bankId).optional(),
});
export type StatementRow = z.infer<typeof statementRowSchema>;

export const statementLineErrorSchema = z.object({
  line: z.int().min(1),
  reason: z.string(),
});
export type StatementLineError = z.infer<typeof statementLineErrorSchema>;

export const statementFormatSchema = z.enum(['csv', 'ofx', 'qif']);
export type StatementFormat = z.infer<typeof statementFormatSchema>;

export const statementActionSchema = z.enum(['add', 'skip', 'same']);
export type StatementAction = z.infer<typeof statementActionSchema>;

const idSchema = z.string().min(1).max(100);

/** What the user chose for one row; rows without one keep the default. */
export const statementDecisionSchema = z.strictObject({
  row: z.int().min(0).max(statementLimits.rows),
  /** `add` records it, `skip` leaves it out, `same` says it is logged. */
  action: statementActionSchema.optional(),
  categoryId: idSchema.optional(),
  /** Record it as a transfer with this other account. */
  transferAccountId: idSchema.optional(),
  /** That account's entry, turned into the transfer instead of a new one. */
  transferEntryId: idSchema.optional(),
});
export type StatementDecision = z.infer<typeof statementDecisionSchema>;

export const statementRequestSchema = z.strictObject({
  accountId: idSchema,
  /** The file's bytes in base64. */
  file: z.base64().max(Math.ceil(statementLimits.bytes / 3) * 4),
  mapping: csvMappingSchema.optional(),
  dateOrder: dateOrderSchema.optional(),
  decimalMark: decimalMarkSchema.optional(),
  decisions: z
    .array(statementDecisionSchema)
    .max(statementLimits.rows)
    .optional(),
});
export type StatementRequest = z.infer<typeof statementRequestSchema>;

export const statementStatusSchema = z.enum(['new', 'logged', 'left-out']);
export type StatementStatus = z.infer<typeof statementStatusSchema>;

export const leftOutReasonSchema = z.enum([
  'undone',
  'before-opening',
  'reconciled',
  'future',
  'zero',
  'repeated-id',
]);
export type LeftOutReason = z.infer<typeof leftOutReasonSchema>;

const loggedEntrySchema = z.object({
  id: z.string(),
  date: localDateSchema,
  note: z.string().nullable(),
});

export const statementPreviewRowSchema = z.object({
  row: z.int(),
  line: z.int(),
  date: localDateSchema,
  amount: moneySchema,
  description: z.string(),
  status: statementStatusSchema,
  /** Of `logged`: true when this row was imported before. */
  certain: z.boolean(),
  /** Of `logged`: a row imported before, worded or numbered otherwise now. */
  changed: z.boolean(),
  reason: leftOutReasonSchema.nullable(),
  /** Whether `add` is allowed. */
  includable: z.boolean(),
  /** What a confirmed import does with it. */
  action: statementActionSchema,
  /** The logged entry it matches. */
  entry: loggedEntrySchema.nullable(),
  categoryId: z.string().nullable(),
  transferAccountId: z.string().nullable(),
  transferEntryId: z.string().nullable(),
  /** Another account already has the opposite amount. */
  transferOffer: z
    .object({
      accountId: z.string(),
      entryId: z.string(),
      date: localDateSchema,
      note: z.string().nullable(),
    })
    .nullable(),
  /** A paycheck category: importing it starts a cycle. */
  startsCycle: z.boolean(),
});
export type StatementPreviewRow = z.infer<typeof statementPreviewRowSchema>;

export const statementQuestionSchema = z.enum([
  'columns',
  'dateOrder',
  'decimalMark',
]);
export type StatementQuestion = z.infer<typeof statementQuestionSchema>;

export const statementPreviewSchema = z.object({
  format: statementFormatSchema,
  /** What must be answered before there are rows. */
  questions: z.array(statementQuestionSchema),
  csv: z
    .object({
      /** Column names: the header's, or empty without one. */
      header: z.array(z.string()),
      columns: z.int(),
      /** The first few data rows. */
      samples: z.array(z.array(z.string())),
      mapping: csvMappingSchema,
      /** The mapping was saved by an earlier import. */
      remembered: z.boolean(),
    })
    .nullable(),
  dateOrder: dateOrderSchema.nullable(),
  decimalMark: decimalMarkSchema.nullable(),
  rows: z.array(statementPreviewRowSchema),
  errors: z.array(statementLineErrorSchema),
  /** Every unreadable line, listed or not. */
  errorCount: z.int(),
  counts: z.object({
    new: z.int(),
    logged: z.int(),
    leftOut: z.int(),
    /** Rows a confirmed import adds to the account. */
    toAdd: z.int(),
    /** Rows to add that still need a category. */
    uncategorised: z.int(),
  }),
  /** The closing balance the file states, beside the account's. */
  closing: z
    .object({
      on: localDateSchema,
      stated: moneySchema,
      /** The account on that day once the chosen rows are added. */
      account: moneySchema,
      /** stated − account. */
      difference: moneySchema,
    })
    .nullable(),
});
export type StatementPreview = z.infer<typeof statementPreviewSchema>;

export const statementImportSchema = z.object({
  id: z.string(),
  accountId: z.string(),
  createdAt: z.string(),
  /** Entries it recorded or turned into transfers. */
  entries: z.int(),
});
export type StatementImport = z.infer<typeof statementImportSchema>;

export const statementResultSchema = z.object({
  /** Null when there was nothing to write. */
  importId: z.string().nullable(),
  added: z.int(),
  /** Rows tied to an entry that was there already. */
  matched: z.int(),
});
export type StatementResult = z.infer<typeof statementResultSchema>;

export const statementImportListSchema = z.object({
  imports: z.array(statementImportSchema),
});

export const statementUndoSchema = z.object({
  undone: z.int(),
  /** Left alone, as they were changed since. */
  kept: z.int(),
});
export type StatementUndo = z.infer<typeof statementUndoSchema>;
