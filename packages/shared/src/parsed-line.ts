import { z } from 'zod';
import { localDateSchema, localTimeSchema } from './dates.ts';
import { fundingSchema, idSchema } from './ledger.ts';
import { currencyCodeSchema, moneySchema } from './money/schemas.ts';

// What a typed line means (docs/grammar.md, FR-I1). The answer is useful
// while the line is still being typed: whatever was understood is a field,
// and everything else is a problem or still missing.

/** The longest line that is read; far more than anyone types. */
export const maxLineLength = 10_000;

export const parseLineQuerySchema = z.object({
  /** One line, as typed. `+` must be sent as `%2B`. */
  line: z.string().max(maxLineLength),
  /**
   * The account for a line that names none, after the category's own
   * default account. Not used by a transfer.
   */
  defaultAccountId: idSchema.optional(),
});

/** The rules of the grammar; those from `lend` on are named but not parsed yet. */
export const lineFormSchema = z.enum([
  'entry',
  'split',
  'owe',
  'transfer',
  'lend',
  'borrow',
  'repay',
  'balance',
  'payday',
  'rate',
  'undo',
  'query',
]);
export type LineForm = z.infer<typeof lineFormSchema>;

/**
 * How a name was found: in full, by its unique beginning, by its last word,
 * or not typed at all but taken from a default.
 */
export const nameMatchSchema = z.enum([
  'name',
  'prefix',
  'last-word',
  'default',
]);
export type NameMatch = z.infer<typeof nameMatchSchema>;

const spanFields = {
  /** Where it starts in the line, in UTF-16 units. */
  start: z.int().min(0),
  /** Just past its last character. */
  end: z.int().min(0),
};

export const parsedAccountSchema = z.object({
  id: idSchema,
  name: z.string(),
  currency: currencyCodeSchema,
  match: nameMatchSchema,
});
export type ParsedAccount = z.infer<typeof parsedAccountSchema>;

export const parsedNameSchema = z.object({
  id: idSchema,
  name: z.string(),
  match: nameMatchSchema,
});
export type ParsedName = z.infer<typeof parsedNameSchema>;

export const parsedPersonSchema = z.object({
  /** The name as used before, else as typed; null when none is typed yet. */
  name: z.string().nullable(),
  /** An earlier IOU has this person. A new name is not a problem. */
  known: z.boolean(),
  /** For a new name: the known person it may be short or a slip for. */
  suggestion: z.string().nullable(),
  /** What the person owes, in the account's currency. */
  amount: moneySchema.nullable(),
});
export type ParsedPerson = z.infer<typeof parsedPersonSchema>;

export const pieceFieldSchema = z.enum([
  'form',
  'amount',
  'category',
  'line-amount',
  'account',
  'charged-amount',
  'to-account',
  'received-amount',
  'date',
  'time',
  'funding',
  'spread',
  'tag',
  'person',
  'person-amount',
  'note',
]);
export type PieceField = z.infer<typeof pieceFieldSchema>;

export const parsedPieceSchema = z.object({
  field: pieceFieldSchema,
  ...spanFields,
});
export type ParsedPiece = z.infer<typeof parsedPieceSchema>;

/** What the line still needs; not a mistake. */
export const missingFieldSchema = z.enum([
  'amount',
  'category',
  /** A split does not add up to its amount yet; see `unassigned`. */
  'split-line',
  'account',
  /** The price is in another currency than the account. */
  'charged-amount',
  'to-account',
  /** The two accounts have different currencies. */
  'received-amount',
  /** A date, time or marker that stops half-way at the end of the line. */
  'date',
  'time',
  'marker',
  'tag',
  'person',
  'person-amount',
]);
export type MissingField = z.infer<typeof missingFieldSchema>;

export const lineProblemCodeSchema = z.enum([
  // The start of the line
  'unknown-form',
  'missing-sign',
  'unknown-sign',
  'space-after-sign',
  'several-lines',
  // Amounts
  'invalid-number',
  'ambiguous-number',
  'too-many-decimals',
  'amount-too-large',
  'zero-amount',
  'unexpected-number',
  'unknown-symbol',
  'ambiguous-symbol',
  'misplaced-currency',
  'currency-mismatch',
  'split-mismatch',
  'owed-exceeds-total',
  // Names
  'unknown-category',
  'ambiguous-category',
  'category-kind',
  'unknown-account',
  'ambiguous-account',
  'same-account',
  'needs-account',
  'unknown-tag',
  'ambiguous-tag',
  'unknown-marker',
  'unexpected-word',
  // Dates and times
  'invalid-date',
  'ambiguous-date',
  'invalid-time',
  // Pieces that are clear but not where, or on what, the grammar has them
  'out-of-order',
  'repeated',
  'space-around-arrow',
  'too-many',
  'too-long',
  'account-not-allowed',
  'date-not-allowed',
  'time-not-allowed',
  'outside-not-allowed',
  'spread-not-allowed',
  'tag-not-allowed',
  'note-not-allowed',
  'owe-not-allowed',
  'from-not-allowed',
  'sign-not-allowed',
  'symbol-not-allowed',
  'foreign-not-allowed',
]);
export type LineProblemCode = z.infer<typeof lineProblemCodeSchema>;

export const lineProblemSchema = z.object({
  code: lineProblemCodeSchema,
  /** The offending text: the line from `start` to `end`. */
  text: z.string(),
  ...spanFields,
  /**
   * The closest valid text to put in place of `text`: null when there is
   * none, empty when the text has to go.
   */
  suggestion: z.string().nullable(),
  /** Every reading of an ambiguous text, with the id of a named thing. */
  candidates: z.array(z.object({ text: z.string(), id: idSchema.nullable() })),
});
export type LineProblem = z.infer<typeof lineProblemSchema>;

export const lineNoticeSchema = z.enum([
  /** Entry times are turned off, so the time is not kept. */
  'time-dropped',
  /** A split bill with people keeps no time of day. */
  'time-not-kept',
]);
export type LineNotice = z.infer<typeof lineNoticeSchema>;

export const parsedLineSchema = z.object({
  /**
   * `empty`: nothing typed. `incomplete`: no mistakes, but `missing` lists
   * what is needed. `invalid`: see `problems`. `unsupported`: a valid start
   * of a form that cannot be saved from a line yet; see `form`. `ready`:
   * complete, for the user to confirm.
   */
  status: z.enum(['empty', 'incomplete', 'invalid', 'unsupported', 'ready']),
  form: lineFormSchema.nullable(),
  kind: z.enum(['expense', 'income', 'transfer']).nullable(),
  /**
   * What leaves or reaches the account, always positive and in its currency;
   * for a transfer, what is sent. Null while a foreign price has no charged
   * amount. With no account yet, the amount as typed.
   */
  amount: moneySchema.nullable(),
  /** The price, when it is in another currency than the account. */
  foreignAmount: moneySchema.nullable(),
  /** The account; for a transfer, the one the money leaves. */
  account: parsedAccountSchema.nullable(),
  toAccount: parsedAccountSchema.nullable(),
  /** What arrives, when the two accounts have different currencies. */
  received: moneySchema.nullable(),
  /** Null for a split; see `lines`. */
  category: parsedNameSchema.nullable(),
  /** A split's shares, in the price's currency, in the order typed. */
  lines: z.array(
    z.object({
      category: parsedNameSchema.nullable(),
      amount: moneySchema.nullable(),
    }),
  ),
  /** What the shares of a split leave over; null when they pass the total. */
  unassigned: moneySchema.nullable(),
  /** Who owes a part of the payment. */
  people: z.array(parsedPersonSchema),
  /**
   * With people: the user's own part, once every person has an amount. Zero
   * makes the entry a loan.
   */
  ownShare: moneySchema.nullable(),
  /** The date typed, else today; null while the typed one is unreadable. */
  date: localDateSchema.nullable(),
  /** The time typed, else now when the setting fills it in. */
  time: localTimeSchema.nullable(),
  tags: z.array(parsedNameSchema),
  note: z.string().nullable(),
  /** Spending only. */
  funding: fundingSchema.nullable(),
  /**
   * Spending only: typed to be spread over the days left (true) or to count
   * against its own day (false), ADR 0054. Null leaves it to the category.
   */
  spread: z.boolean().nullable(),
  /**
   * Where each understood piece was typed, in line order. A field without a
   * piece was filled from a default.
   */
  pieces: z.array(parsedPieceSchema),
  missing: z.array(missingFieldSchema),
  /** In line order, at most 20. */
  problems: z.array(lineProblemSchema),
  notices: z.array(lineNoticeSchema),
  /** Words that fit nowhere, for use as the payee or note. */
  unknown: z.array(z.object({ text: z.string(), ...spanFields })),
});
export type ParsedLine = z.infer<typeof parsedLineSchema>;

/**
 * How the latest earlier entry with a payee like the unknown words was
 * filed. A hint to offer, never part of what the line says.
 */
export const lastUsedSchema = z.object({
  /** The unknown words it was looked up with. */
  text: z.string(),
  /** The note of that entry. */
  note: z.string(),
  /** Whether the whole note matches, or only its beginning. */
  match: z.enum(['exact', 'prefix']),
  /** Null when that entry was split, or the category cannot be used. */
  category: z.object({ id: idSchema, name: z.string() }).nullable(),
  /** Null when the account is archived. */
  account: z.object({ id: idSchema, name: z.string() }).nullable(),
  on: localDateSchema,
});
export type LastUsedView = z.infer<typeof lastUsedSchema>;

export const parsedLineViewSchema = parsedLineSchema.extend({
  lastUsed: lastUsedSchema.nullable(),
});
export type ParsedLineView = z.infer<typeof parsedLineViewSchema>;
