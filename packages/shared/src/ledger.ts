import { refundOfSchema } from './refunds.ts';
import { z } from 'zod';
import { categoryColourSchema, categoryIconSchema } from './category-style.ts';
import { localDateSchema, localTimeSchema } from './dates.ts';
import { billScheduleInputSchema, billScheduleViewSchema } from './schedule.ts';
import { entryPayeeSchema, payeeNameSchema } from './payees.ts';
import {
  currencyCodeSchema,
  moneySchema,
  rateSchema,
} from './money/schemas.ts';
import { entryNoticeSchema, withdrawalLinkSchema } from './withdrawal-links.ts';

// Request and response shapes for ledger accounts, categories and tags
// (docs/domain.md "Accounts and double-entry", FR-L2, FR-L3, FR-L7, FR-L8).

export const idSchema = z.string().min(1).max(64);
const nameSchema = z.string().trim().min(1).max(100);

export const budgetGroupSchema = z.enum(['on', 'off']);
export const accountKindSchema = z.enum([
  'asset',
  'liability',
  'receivable',
  'payable',
]);

export const accountSchema = z.object({
  id: idSchema,
  name: z.string(),
  kind: accountKindSchema,
  currency: currencyCodeSchema,
  /**
   * `on` when its pool counts toward the daily number today, else `off`.
   */
  budgetGroup: budgetGroupSchema,
  /** The pool it is in today. */
  poolId: idSchema,
  balance: moneySchema,
  archived: z.boolean(),
  createdAt: z.iso.datetime(),
  /**
   * A chart series role of the active theme; null follows the pool's colour.
   */
  colour: categoryColourSchema.nullable(),
  /** A key from the fixed icon set; null shows the kind's icon. */
  icon: categoryIconSchema.nullable(),
  /**
   * A credit (liability) account's limit in its currency; null when not set
   * and always null for other kinds. Shown, never acted on.
   */
  creditLimit: moneySchema.nullable(),
  /**
   * What is still free to spend on the card: `creditLimit` plus `balance`
   * (a debt is a negative balance, so owing 400 on a 2 000 limit leaves
   * 1 600). It is not clamped: past the limit it is negative, and a card in
   * credit leaves more than the limit. Null without a limit.
   */
  creditAvailable: moneySchema.nullable(),
  /** The day of the month the payment is due (1 to 31); credit only. */
  dueDay: z.number().int().min(1).max(31).nullable(),
  /**
   * The least the card asks for each month, in its currency; credit only.
   * Shown, never acted on: it creates no bill.
   */
  minPayment: moneySchema.nullable(),
  /** What sort of account it is in the owner's words; null when not set. */
  subtype: z.string().nullable(),
  /**
   * The next date on or after the user's today that falls on `dueDay`, in a
   * month shorter than the day the last day of that month. Informational: a
   * due day creates no bill. Null without a due day.
   */
  nextDueOn: localDateSchema.nullable(),
  /**
   * The latest day the bank's balance matched, directly or after an
   * adjustment that was not undone since.
   */
  lastReconciledOn: localDateSchema.nullable(),
  /**
   * An open account never reconciled, or not for more than 30 days before
   * the user's today.
   */
  reconcileDue: z.boolean(),
});
export type AccountView = z.infer<typeof accountSchema>;

/** A sum in the default currency, and the currencies it leaves out. */
export const figureSchema = z.object({
  amount: moneySchema,
  /** Currencies without a rate to the default one, left out of `amount`. */
  missingRates: z.array(currencyCodeSchema),
});
export type FigureView = z.infer<typeof figureSchema>;

export const accountListSchema = z.object({
  accounts: z.array(accountSchema),
  /**
   * Open accounts' balances per budget group, in the default currency at
   * today's rates. Savings are never added to the on-budget total.
   */
  totals: z.object({
    on: figureSchema,
    off: figureSchema,
    /**
     * Open credit (liability) accounts' balances summed in the default
     * currency, so negative while money is owed. Currencies without a rate
     * are left out and listed in `missingRates`, as in every total.
     */
    creditOwed: figureSchema,
    /**
     * The limits of the open credit accounts that have one, in the default
     * currency at today's rates.
     */
    creditLimit: figureSchema,
    /**
     * What is free on those same accounts (`creditLimit` plus their
     * balances), in the default currency; accounts without a limit are in
     * neither this nor `creditLimit`, so available ÷ limit is a fair bar.
     */
    creditAvailable: figureSchema,
  }),
});
export type AccountListView = z.infer<typeof accountListSchema>;

export const listAccountsQuerySchema = z.object({
  includeArchived: z.stringbool().optional(),
});

/** A credit limit is more than zero and in the account's currency. */
const creditLimitSchema = moneySchema.refine((m) => m.amountMinor > 0, {
  error: 'The limit must be more than zero',
});
const dueDaySchema = z.number().int().min(1).max(31);
/** A minimum payment is more than zero and in the account's currency. */
const minPaymentSchema = moneySchema.refine((m) => m.amountMinor > 0, {
  error: 'The minimum payment must be more than zero',
});
const subtypeSchema = z.string().trim().min(1).max(100);

export const createAccountBodySchema = z
  .object({
    name: nameSchema,
    kind: accountKindSchema.default('asset'),
    currency: currencyCodeSchema,
    budgetGroup: budgetGroupSchema.default('on'),
    colour: categoryColourSchema.optional(),
    icon: categoryIconSchema.optional(),
    /** Credit (liability) accounts only; in the account's currency. */
    creditLimit: creditLimitSchema.optional(),
    /** Credit (liability) accounts only; informational, creates no bill. */
    dueDay: dueDaySchema.optional(),
    /** Credit (liability) accounts only; in the account's currency. */
    minPayment: minPaymentSchema.optional(),
    subtype: subtypeSchema.optional(),
    /** Posted against Equity:Opening; negative for a debt. */
    openingBalance: moneySchema.optional(),
    /** The opening balance's date; today when omitted. */
    openedOn: localDateSchema.optional(),
  })
  .refine(
    (body) =>
      body.kind === 'liability' ||
      (body.creditLimit === undefined &&
        body.dueDay === undefined &&
        body.minPayment === undefined),
    {
      error:
        'A credit limit, a due day and a minimum payment belong to credit accounts',
      path: ['kind'],
    },
  );
export type CreateAccountBody = z.input<typeof createAccountBodySchema>;

export const updateAccountBodySchema = z
  .object({
    name: nameSchema.optional(),
    /** Moves the account on or off budget from today. */
    budgetGroup: budgetGroupSchema.optional(),
    /** Null clears it, so the account follows its pool's colour again. */
    colour: categoryColourSchema.nullable().optional(),
    icon: categoryIconSchema.nullable().optional(),
    /** Credit accounts only; null clears it. In the account's currency. */
    creditLimit: creditLimitSchema.nullable().optional(),
    /** Credit accounts only; null clears it. */
    dueDay: dueDaySchema.nullable().optional(),
    /** Credit accounts only; null clears it. In the account's currency. */
    minPayment: minPaymentSchema.nullable().optional(),
    /** Null clears it. */
    subtype: subtypeSchema.nullable().optional(),
  })
  .refine((body) => Object.values(body).some((v) => v !== undefined), {
    error: 'Change at least one field',
  });

export const archiveAccountBodySchema = z.object({
  /** Clears a remaining balance before archiving. */
  settle: z
    .discriminatedUnion('method', [
      z.object({ method: z.literal('transfer'), toAccountId: idSchema }),
      z.object({ method: z.literal('write_off') }),
    ])
    .optional(),
});

/**
 * How much each way of clearing a balance before archiving would lower
 * today's "left today" figure, in the default currency. Negative when it
 * would raise it; zero when the account holds nothing.
 */
export const archiveImpactSchema = z.object({
  /** Today's left-today figure now, before archiving. */
  leftToday: moneySchema,
  writeOff: z.object({
    leftTodayDrop: moneySchema,
    /** Left today once the write-off is recorded. */
    leftTodayAfter: moneySchema,
  }),
  /** One entry per open account in the same currency. */
  transfers: z.array(
    z.object({
      toAccountId: idSchema,
      leftTodayDrop: moneySchema,
      /** Left today once the transfer is recorded. */
      leftTodayAfter: moneySchema,
    }),
  ),
});
export type ArchiveImpactView = z.infer<typeof archiveImpactSchema>;

export const reconcileBodySchema = z
  .object({
    /** The bank's balance at the end of `on`; negative for money owed. */
    balance: moneySchema.optional(),
    /**
     * Instead of `balance`: what a debt's statement shows as owed, a
     * positive amount (negative for a credit). Compared as its negative.
     */
    amountOwed: moneySchema.optional(),
    /** Today when omitted; never later. */
    on: localDateSchema.optional(),
    /** Post the difference as a balance adjustment. */
    adjust: z.boolean().optional(),
    /**
     * The difference the user saw; the adjustment is refused if it moved,
     * unless it moved to zero, which records a match.
     */
    expectedDifference: moneySchema.optional(),
  })
  .refine(
    (body) => (body.balance === undefined) !== (body.amountOwed === undefined),
    {
      error: 'Give either balance or amountOwed',
      path: ['balance'],
    },
  );
export type ReconcileBody = z.input<typeof reconcileBodySchema>;

export const categoryKindSchema = z.enum(['expense', 'income', 'transfer']);

/**
 * What an income category is. `earned` and `passive` count as earnings (a
 * cycle's income, the savings-rate base); `gift` and `refund` are other
 * inflows, shown apart. Only an income category can be anything but
 * `earned`, and a paycheck category is always `earned`.
 */
export const incomeClassSchema = z.enum([
  'earned',
  'passive',
  'gift',
  'refund',
]);
export type IncomeClass = z.infer<typeof incomeClassSchema>;

export const categorySchema = z.object({
  id: idSchema,
  name: z.string(),
  kind: categoryKindSchema,
  parentId: idSchema.nullable(),
  isPaycheck: z.boolean(),
  incomeClass: incomeClassSchema,
  /**
   * What new spending here does to the daily number (ADR 0054): true spreads
   * it over the days left, false counts it against its day, and null follows
   * the parent (a top-level category then counts against the day).
   */
  spread: z.boolean().nullable(),
  position: z.int(),
  /** A chart series role; null follows the parent, else a default. */
  colour: categoryColourSchema.nullable(),
  /** A Lucide icon from the fixed set; null follows the parent. */
  icon: categoryIconSchema.nullable(),
  /** Set once merged; the category then only resolves old entries. */
  mergedIntoId: idSchema.nullable(),
});
export type CategoryView = z.infer<typeof categorySchema>;

export const categoryListSchema = z.object({
  categories: z.array(categorySchema),
});

export const listCategoriesQuerySchema = z.object({
  includeMerged: z.stringbool().optional(),
});

export const createCategoryBodySchema = z.object({
  name: nameSchema,
  /** Required for a top-level category; a subcategory takes its parent's. */
  kind: categoryKindSchema.optional(),
  parentId: idSchema.optional(),
  isPaycheck: z.boolean().default(false),
  /** Defaults to the parent's class, else `earned`. */
  incomeClass: incomeClassSchema.optional(),
  /** Expense categories only; omitted or null follows the parent. */
  spread: z.boolean().nullable().optional(),
  position: z.int().min(0).max(10_000).optional(),
  colour: categoryColourSchema.optional(),
  icon: categoryIconSchema.optional(),
});

export const updateCategoryBodySchema = z
  .object({
    name: nameSchema.optional(),
    parentId: idSchema.nullable().optional(),
    isPaycheck: z.boolean().optional(),
    incomeClass: incomeClassSchema.optional(),
    /** For new entries; those already recorded stay as they are. */
    spread: z.boolean().nullable().optional(),
    position: z.int().min(0).max(10_000).optional(),
    /** null clears it. */
    colour: categoryColourSchema.nullable().optional(),
    icon: categoryIconSchema.nullable().optional(),
  })
  .refine((body) => Object.values(body).some((v) => v !== undefined), {
    error: 'Change at least one field',
  });

export const deleteCategoryQuerySchema = z.object({
  /** Required when the category is in use. */
  mergeInto: idSchema.optional(),
});

export const tagSchema = z.object({ id: idSchema, name: z.string() });
export type TagView = z.infer<typeof tagSchema>;
export const tagListSchema = z.object({ tags: z.array(tagSchema) });
export const tagBodySchema = z.object({ name: nameSchema });

export const idParamSchema = z.object({ id: idSchema });

// Transactions (FR-L1, FR-L4, FR-X3). Amounts are always money objects in
// minor units; the server builds every entry through core.

export const transactionKindSchema = z.enum([
  'expense',
  'income',
  'transfer',
  'opening',
  'write_off',
  'budget_switch',
  'reversal',
]);

export const postingSchema = z.object({
  accountId: idSchema,
  /** Set for balancing accounts: expenses, income, opening, conversion. */
  systemRole: z
    .enum([
      'expenses',
      'income',
      'opening',
      'conversion',
      'receivables',
      'payables',
    ])
    .nullable(),
  amount: moneySchema,
  categoryId: idSchema.nullable(),
  /**
   * On an expense line: the daily number takes it from every day left in
   * the cycle, not from its own day (ADR 0054). Left out otherwise. It is the
   * user's choice for the line, else what its category says now.
   */
  spread: z.literal(true).optional(),
  /** What the user chose for the line; left out, it follows its category. */
  spreadChoice: z.boolean().optional(),
});

/**
 * Whose money paid for an expense: the user's `own`, or `outside` money that
 * was never theirs to budget, such as a gift spent on a purchase. Reports
 * and pace leave an outside expense out of spending and show it apart.
 */
export const fundingSchema = z.enum(['own', 'outside']);
export type Funding = z.infer<typeof fundingSchema>;

/**
 * What a user reads for a balance adjustment (ADR 0043), which has no
 * category: the UI and the exports show it, and the search matches it.
 */
export const balanceAdjustmentLabel = 'Balance adjustment';

export const transactionSchema = z.object({
  id: idSchema,
  kind: transactionKindSchema,
  occurredOn: localDateSchema,
  /** The time of day it happened, when one was given. */
  occurredTime: localTimeSchema.nullable(),
  createdAt: z.iso.datetime(),
  /** Its place within its day; entries sort by date, then this. */
  sortRank: z.string(),
  /**
   * How it was added: typed in the app (`web`), sent by a chat gateway
   * (`chat`), by another API caller (`api`), imported, or made by Allotr.
   */
  source: z.enum(['web', 'chat', 'api', 'import', 'system']),
  categoryId: idSchema.nullable(),
  /**
   * A balance adjustment: reconciling posted it (or it is a version or the
   * undo of one). It has no category, and it is neither spending nor income
   * in any total.
   */
  adjustment: z.literal(true).optional(),
  note: z.string().nullable(),
  /**
   * Who was paid, or who paid, when it was given (ADR 0044). Only expenses
   * and income have one.
   */
  payee: entryPayeeSchema.nullable(),
  /** `own` unless it is an expense paid with outside money; an undo is `own`. */
  funding: fundingSchema,
  postings: z.array(postingSchema),
  reversesId: idSchema.nullable(),
  /** The undo of this entry, if it was undone. */
  reversedById: idSchema.nullable(),
  /** The copy that brought this entry back after it was undone. */
  restoredById: idSchema.nullable(),
  /** The earlier version this entry replaced in an edit. */
  replacesId: idSchema.nullable(),
  /** The newer version that replaced this entry in an edit. */
  replacedById: idSchema.nullable(),
  /** Units received per unit sent, for cross-currency entries. */
  impliedRate: rateSchema.nullable(),
  budgetSwitch: z
    .object({ accountId: idSchema, budgetGroup: budgetGroupSchema })
    .nullable(),
  tagIds: z.array(idSchema),
  /**
   * The bill this entry paid, when it was marked as paying one (a payment
   * recorded with the mark, or an entry linked to it); else null. An entry
   * pays at most one bill due date, and unmarking the payment clears this.
   */
  billId: idSchema.nullable(),
  /** The name of that bill; null with `billId`. */
  billName: z.string().nullable(),
  /** The due date it pays; left out with `billId`. */
  billDueOn: localDateSchema.optional(),
  /**
   * Every due date the entry paid and how much of it went to each, when it
   * paid parts or several; left out for one that settled one due date whole.
   * `billId` and the fields with it name the first.
   */
  billShares: z
    .array(
      z.object({
        billId: idSchema,
        billName: z.string(),
        dueOn: localDateSchema,
        amount: moneySchema,
      }),
    )
    .optional(),
  /**
   * The due date of a repeating entry this one logged; `auto` when the app
   * recorded it itself. Left out otherwise.
   */
  recurring: z
    .object({ id: idSchema, dueOn: localDateSchema, auto: z.boolean() })
    .optional(),
  /**
   * The withdrawal links on this entry (ADR 0038), as the withdrawal or as
   * the expense, oldest first. Removed links are not listed. A link that
   * does not count (an entry was undone, or no longer fits) is listed with
   * `valid: false` and its `reason`.
   */
  withdrawalLinks: z.array(withdrawalLinkSchema),
  /** Set on a refund (ADR 0045): the purchase it gives money back for. */
  refundOf: refundOfSchema.optional(),
});
export type TransactionView = z.infer<typeof transactionSchema>;

const entryFields = {
  /** The entry's date in the user's time zone; today when omitted. */
  occurredOn: localDateSchema.optional(),
  /**
   * The time of day it happened, HH:MM in the user's time zone. Kept only
   * when the user has entry times turned on.
   */
  occurredTime: localTimeSchema.optional(),
  note: z.string().trim().min(1).max(500).optional(),
  tagIds: z.array(idSchema).max(20).optional(),
};

/** One category's share of a split expense or income (FR-L5). */
export const splitLineSchema = z.object({
  categoryId: idSchema,
  /** In the foreign price's currency if there is one, else the account's. */
  amount: moneySchema,
  /** Spending only, and for this line: as `spread` on the entry. */
  spread: z.boolean().nullable().optional(),
});

const spendFields = {
  accountId: idSchema,
  /** In the account's currency. */
  amount: moneySchema,
  /** The entry's category; give this or `lines`. */
  categoryId: idSchema.optional(),
  /**
   * A split across categories instead of `categoryId`: two or more lines
   * with distinct categories that add up to the amount (or foreign price).
   */
  lines: z.array(splitLineSchema).min(2).max(20).optional(),
  /** The price in another currency, recorded as well (FR-X3). */
  foreignAmount: moneySchema.optional(),
  ...entryFields,
};

const oneCategorySide = (body: {
  categoryId?: string | undefined;
  lines?: unknown[] | undefined;
}) => (body.categoryId === undefined) !== (body.lines === undefined);
const oneCategorySideError = {
  error: 'Give either categoryId or lines',
  path: ['categoryId'],
};
// An edit of a balance adjustment may give neither; the server refuses that
// for any other entry.
const notBothCategorySides = (body: {
  categoryId?: string | undefined;
  lines?: unknown[] | undefined;
}) => body.categoryId === undefined || body.lines === undefined;

function transactionBody<P extends z.ZodType<string | null | undefined>>(
  categorySide: (body: {
    categoryId?: string | undefined;
    lines?: unknown[] | undefined;
  }) => boolean,
  payee: P,
) {
  return z.discriminatedUnion('kind', [
    z
      .object({
        kind: z.literal('expense'),
        ...spendFields,
        payee,
        /**
         * `outside` when money that was never the user's to budget paid for
         * it. On an edit, omitted keeps the entry's funding; elsewhere `own`.
         */
        funding: fundingSchema.optional(),
        /**
         * Whether the daily number takes it from every day left (true) or
         * from its own day (false); ADR 0054. A line's own `spread` wins.
         * Null follows the category, also when its setting changes later.
         * Omitted, an edit keeps what was chosen for that category, and a new
         * entry follows it.
         */
        spread: z.boolean().nullable().optional(),
      })
      .refine(categorySide, oneCategorySideError),
    z
      .object({ kind: z.literal('income'), ...spendFields, payee })
      .refine(categorySide, oneCategorySideError),
    z.object({
      kind: z.literal('transfer'),
      fromAccountId: idSchema,
      toAccountId: idSchema,
      /** In the source account's currency. */
      sent: moneySchema,
      /** In the target account's currency; required when it differs. */
      received: moneySchema.optional(),
      categoryId: idSchema.optional(),
      ...entryFields,
    }),
  ]);
}

/**
 * The payee's name. A new name makes a new payee; another spelling of a
 * known one (case and spaces aside) is that one.
 */
export const createTransactionBodySchema = transactionBody(
  oneCategorySide,
  payeeNameSchema.optional(),
);
/**
 * An edit: as a new entry, except that a balance adjustment kept as one is
 * sent with no category.
 */
export const editTransactionBodySchema = transactionBody(
  notBothCategorySides,
  // Omitted keeps the entry's payee; null removes it.
  payeeNameSchema.nullable().optional(),
);
export type CreateTransactionBody = z.infer<typeof createTransactionBodySchema>;
export type EditTransactionBody = z.infer<typeof editTransactionBodySchema>;

export const idempotencyHeaderSchema = z.object({
  'idempotency-key': z.string().min(1).max(200).optional(),
});

export const reverseTransactionBodySchema = z.object({
  note: z.string().trim().min(1).max(500).optional(),
});

/**
 * Where to move an entry within its day: right after `afterId`, or to the
 * start of the day when it is null. The order is oldest first.
 */
export const moveTransactionBodySchema = z.object({
  afterId: idSchema.nullable(),
});
export type MoveTransactionBody = z.infer<typeof moveTransactionBodySchema>;

/** A day's entries in their order, oldest first, after a move. */
export const dayOrderSchema = z.object({
  occurredOn: localDateSchema,
  ids: z.array(idSchema),
});
export type DayOrderView = z.infer<typeof dayOrderSchema>;

export const editedTransactionSchema = z.object({
  reversal: transactionSchema,
  replacement: transactionSchema,
  /** Side effects the user should know about; empty when there are none. */
  notices: z.array(entryNoticeSchema),
});

/** One ID, or up to 50 comma-separated IDs, as a list. */
const idListSchema = z
  .string()
  .transform((value) => value.split(','))
  .pipe(z.array(idSchema).min(1).max(50));

/**
 * The order of a list. `date-desc` (default) is newest first, then the
 * latest place in the day first; `date-asc` the reverse. `amount-desc` and
 * `amount-asc` order by the entry's size, the largest posting magnitude in
 * minor units of its own currency (amounts in different currencies are
 * compared as written, never converted); ties go newest first. Every order
 * is total, so cursors page through it without gaps or repeats.
 */
export const transactionSortSchema = z.enum([
  'date-desc',
  'date-asc',
  'amount-desc',
  'amount-asc',
]);
export type TransactionSort = z.infer<typeof transactionSortSchema>;

export const listTransactionsQuerySchema = z.object({
  sort: transactionSortSchema.default('date-desc'),
  from: localDateSchema.optional(),
  to: localDateSchema.optional(),
  /**
   * Only entries from this one on, in the order of the day (a paycheck's id
   * starts the cycle it opens, ADR 0039). With `from`/`to` it narrows the
   * days those pick.
   */
  fromEntry: idSchema.optional(),
  /** Only entries ordered before this one; the paycheck that closes a cycle. */
  beforeEntry: idSchema.optional(),
  /** Entries touching any of these accounts (comma-separated). */
  accountId: idListSchema.optional(),
  /**
   * Entries in any of these categories (comma-separated). Each includes
   * its subcategories and categories merged into it.
   */
  categoryId: idListSchema.optional(),
  tagId: idSchema.optional(),
  /**
   * Finds entries whose note or payee name contains this text; case is
   * ignored for A–Z only. Undos match through the entry they undo, as with tags.
   */
  q: z.string().trim().min(1).max(100).optional(),
  /**
   * Finds entries with this payee, by name (case and spaces aside, and the
   * spelling of a payee merged into it), so with `type=expense` and
   * `undone=hide` the period's entries are the ones `/v1/reports/payees`
   * counted for it. Notes are not looked at. Undos match through the entry
   * they undo.
   */
  payee: z.string().trim().min(1).max(500).optional(),
  /**
   * `expense`: entries that post spending; `income`: entries that post
   * income (both read from the postings, as `totals` is, and an undo
   * matches with its entry); `transfer`: transfers and their undos.
   * Omitted, every kind is listed.
   */
  type: z.enum(['expense', 'income', 'transfer']).optional(),
  /**
   * `hide` leaves out undone entries and their undos, as if deleted; the
   * pair nets to zero, so day totals are the same either way. Earlier
   * versions of edited entries, and their undos, are left out either way:
   * they are reached from the entry (`replacesId`).
   */
  undone: z.enum(['show', 'hide']).default('show'),
  /**
   * Also return `groups`: totals per day (newest first) or per category,
   * for every matching entry, not only this page's. `none` returns no
   * groups.
   */
  group: z.enum(['none', 'day', 'category']).default('none'),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  cursor: z.string().max(500).optional(),
});

/** One currency's figures; spent and income are positive. */
export const currencyTotalsSchema = z.object({
  spent: moneySchema,
  income: moneySchema,
  /** `income` minus `spent`. */
  net: moneySchema,
  /**
   * What balance adjustments added (negative: took), outside `spent`,
   * `income` and `net`; left out when zero.
   */
  adjustments: moneySchema.optional(),
});

/**
 * Totals of a set of entries, never summed across currencies. Spent and
 * income are the expense and income legs (a transfer, loan or repayment is
 * neither; a split counts only the user's own share; an undo cancels its
 * entry), in each amount's own currency with no rate applied.
 */
export const entryTotalsSchema = z.object({
  /** Entries in the set, undos included. */
  count: z.number().int().nonnegative(),
  /** One per currency with spent or income, ordered by currency code. */
  byCurrency: z.array(currencyTotalsSchema),
});

export const entryGroupTotalsSchema = entryTotalsSchema.extend({
  /**
   * The day (`YYYY-MM-DD`) or the category ID; null for entries with no
   * category. Days run newest first; categories by ID, none last. By
   * category, a split entry counts in each of its categories.
   */
  key: z.string().nullable(),
});

export const transactionListItemSchema = transactionSchema.extend({
  /**
   * With `group=day|category`, the keys of the `groups` this entry is
   * counted in (a split is in each of its categories; none for an entry
   * with no category is `[null]`), so a list sectioned like `groups`
   * agrees with their totals. Empty for `group=none`.
   */
  groupKeys: z.array(z.string().nullable()),
});

export const transactionListSchema = z.object({
  transactions: z.array(transactionListItemSchema),
  /** Pass as `cursor` for the next, older page; null on the last one. */
  nextCursor: z.string().nullable(),
  /**
   * For each day on this page, newest first: the net change the day's
   * matching entries (all of them, not only this page's) made to the
   * user's own accounts, or to the filtered accounts (only their own
   * postings), in the default currency at that day's rate.
   */
  dayTotals: z.array(
    z.object({
      date: localDateSchema,
      net: moneySchema,
      /** Currencies without a rate that day, left out of `net`. */
      missingRates: z.array(currencyCodeSchema),
    }),
  ),
  /** Every entry the filters match, ignoring `limit` and `cursor`. */
  totals: entryTotalsSchema,
  /** Per `group` of the same entries; empty for `none`. */
  groups: z.array(entryGroupTotalsSchema),
});
export type TransactionListView = z.infer<typeof transactionListSchema>;

// Ledger settings, today's figures, exchange rates and bills (FR-C2,
// FR-C4, FR-C5, FR-X2). Bills are only what the reserve needs until M4.

/**
 * How the next payday is predicted (docs/domain.md "Policies"): a fixed day
 * of the month, the last Monday-to-Friday of the month, or a date the user
 * sets each cycle.
 */
export const paydayRules = ['fixed', 'last-working-day', 'manual'] as const;
export const paydayRuleSchema = z.enum(paydayRules);
export type PaydayRule = z.infer<typeof paydayRuleSchema>;

/**
 * What is set aside first at payday: a fixed amount, or a share of the
 * paycheck in hundredths of a percent (1000 is 10%).
 */
export const payYourselfFirstSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('fixed'), amount: moneySchema }),
  z.object({
    kind: z.literal('percent'),
    basisPoints: z.int().min(0).max(10_000),
  }),
]);

export type PayYourselfFirstSetting = z.output<typeof payYourselfFirstSchema>;

/**
 * Whether entries take a time of day: off (default), optional, or filled
 * in with the current time for today's entries.
 */
export const entryTimesSchema = z.enum(['off', 'optional', 'prefill-now']);
export type EntryTimes = z.infer<typeof entryTimesSchema>;

/** Whether Reports summarises by payday cycle (default) or calendar month. */
export const reportPeriodSchema = z.enum(['cycle', 'month']);
export type ReportPeriod = z.infer<typeof reportPeriodSchema>;

/**
 * How many subcategories a Reports card lists: the top two (default) or
 * all of them.
 */
export const categoryCardsSchema = z.enum(['top', 'all']);
export type CategoryCards = z.infer<typeof categoryCardsSchema>;

export const ledgerSettingsSchema = z.object({
  /** BCP 47 locale for formatting, such as `en-US`. */
  locale: z.string(),
  /** IANA time zone that decides the user's calendar day. */
  timeZone: z.string(),
  /** Figures are reported in it; the ledger is never rewritten. */
  defaultCurrency: currencyCodeSchema,
  /** How the next payday is predicted; `fixed` until the user picks another. */
  paydayRule: paydayRuleSchema,
  /**
   * Day of the month that payday falls on; shorter months use their last
   * day. Used by `fixed`, and by `manual` until the date is set.
   */
  paydayDay: z.int().min(1).max(31),
  /** The next payday, when it differs from the predicted one. */
  paydayOverride: localDateSchema.nullable(),
  /**
   * Lets a savings pool count toward the daily number when its own switch
   * is on (ADR 0021). Off by default: savings are never included.
   */
  countSavingsInDaily: z.boolean(),
  /** Whether budgets follow the cycle (default) or calendar months. */
  budgetPeriod: z.enum(['cycle', 'month']),
  /**
   * What the daily number divides: free money (default), counted pools
   * less bills, or what the daily budgets have left.
   */
  dailyMode: z.enum(['free', 'pool-minus-bills', 'daily-budgets']),
  /**
   * Whether expenses paid with outside money count against budgets. Off by
   * default: they do not (docs/domain.md "Funding").
   */
  outsideConsumesBudgets: z.boolean(),
  /** The savings line first at payday; null for none. */
  payYourselfFirst: payYourselfFirstSchema.nullable(),
  /** Months of average expenses the emergency fund aims at. */
  emergencyMonths: z.int().min(1).max(24),
  /**
   * Days after an IOU's due date (or the day it was recorded, without one)
   * from which money owed to you may be written off.
   */
  iouWriteOffAfterDays: z.int().min(1).max(3650),
  /**
   * Whether new entries take a time of day. Times already recorded are
   * shown whatever this says.
   */
  entryTimes: entryTimesSchema,
  /** The period Reports summarises categories by, on every device. */
  reportPeriod: reportPeriodSchema,
  /** How much of each Reports category card is expanded, on every device. */
  categoryCards: categoryCardsSchema,
});
export type LedgerSettingsView = z.infer<typeof ledgerSettingsSchema>;

export const updateLedgerSettingsBodySchema = z
  .object({
    locale: z.string().trim().min(2).max(35).optional(),
    timeZone: z.string().trim().min(1).max(64).optional(),
    defaultCurrency: currencyCodeSchema.optional(),
    paydayRule: paydayRuleSchema.optional(),
    paydayDay: z.int().min(1).max(31).optional(),
    /** null clears the override. */
    paydayOverride: localDateSchema.nullable().optional(),
    countSavingsInDaily: z.boolean().optional(),
    budgetPeriod: z.enum(['cycle', 'month']).optional(),
    dailyMode: z.enum(['free', 'pool-minus-bills', 'daily-budgets']).optional(),
    outsideConsumesBudgets: z.boolean().optional(),
    /** null clears it. */
    payYourselfFirst: payYourselfFirstSchema.nullable().optional(),
    emergencyMonths: z.int().min(1).max(24).optional(),
    iouWriteOffAfterDays: z.int().min(1).max(3650).optional(),
    entryTimes: entryTimesSchema.optional(),
    reportPeriod: reportPeriodSchema.optional(),
    categoryCards: categoryCardsSchema.optional(),
  })
  .refine((body) => Object.values(body).some((v) => v !== undefined), {
    error: 'Change at least one field',
  });

// Setup after first sign-in (FR-W7): the steps to a first daily number, in
// order. A step is handled once it was saved or skipped.

export const setupSteps = [
  'region',
  'payday',
  'spending',
  'savings',
  'bills',
] as const;
export const setupStepSchema = z.enum(setupSteps);
export type SetupStep = z.infer<typeof setupStepSchema>;

export const setupSchema = z.object({
  /** Setup is over: completed or the rest skipped. */
  finished: z.boolean(),
  /** Steps saved or skipped; resume opens the first step not listed. */
  handled: z
    .array(setupStepSchema)
    .max(setupSteps.length)
    .refine((steps) => new Set(steps).size === steps.length, {
      error: 'List each step once',
    }),
});
export type SetupState = z.infer<typeof setupSchema>;

export const cycleSchema = z.object({
  openedOn: localDateSchema,
  /** The paycheck that opened it; null for the first cycle. */
  openedBy: idSchema.nullable(),
  /** The payday it runs to: the override or the predicted day. */
  payday: localDateSchema,
});

/**
 * How the open cycle's on-budget money divides (docs/domain.md "Cycle
 * allocation"), in the default currency. The parts always add up to
 * `start` exactly; `savings` is negative when more came back from savings
 * than went.
 */
export const cycleAllocationSchema = z.object({
  /** On-budget money when the cycle opened plus income since. */
  start: moneySchema,
  /**
   * The income recorded since the cycle opened, whichever category and
   * account it landed in. `paycheck + carried` is `start` exactly.
   */
  paycheck: moneySchema,
  /**
   * What the cycle opened with, as `start − paycheck`. May be negative when
   * the accounts were overdrawn, or when conversion rounding outweighs a
   * zero balance.
   */
  carried: moneySchema,
  /** Linked bill payments this cycle. */
  paidBills: moneySchema,
  /**
   * Money that went into savings: transfers into off-budget accounts, income
   * paid straight into one, and accounts moved into a savings pool, less
   * `savingsSpent`. Negative when more came back than went.
   */
  savings: moneySchema,
  /**
   * What purchases paid from savings used up of the money that went in this
   * cycle, never more than went in. Left out when it is nothing.
   */
  savingsSpent: moneySchema.optional(),
  /** Spending other than linked bill payments. */
  spent: moneySchema,
  /** Unpaid bills reserved, now: `reservedBills`. */
  reserved: moneySchema,
  /** What is owed to people, now: `reservedIous`. Left out when it is nothing. */
  owed: moneySchema.optional(),
  /** On-budget money less `reserved` and `owed`: the `available` figure. */
  free: moneySchema,
  /**
   * What balance adjustments took from on-budget accounts; negative when
   * they added money. Left out when there are none.
   */
  adjustments: moneySchema.optional(),
  /**
   * What the other parts do not explain: money lent, conversions and the
   * like. Often zero; may be negative.
   */
  other: moneySchema,
  /**
   * Each part's share of `start` in basis points (10 000 is all of it).
   * 0 for a part that is not positive, and for every part when `start` is
   * not positive; largest-remainder rounding, so they add up to 10 000
   * whenever no part is negative.
   */
  shareBp: z.object({
    paidBills: z.int().min(0).max(10000),
    savings: z.int().min(0).max(10000),
    savingsSpent: z.int().min(0).max(10000).optional(),
    spent: z.int().min(0).max(10000),
    reserved: z.int().min(0).max(10000),
    owed: z.int().min(0).max(10000).optional(),
    free: z.int().min(0).max(10000),
    other: z.int().min(0).max(10000),
    adjustments: z.int().min(0).max(10000).optional(),
  }),
});
export type CycleAllocationView = z.infer<typeof cycleAllocationSchema>;

export const todaySchema = z.object({
  /** The user's calendar day. */
  today: localDateSchema,
  cycle: cycleSchema,
  /** The payday, or tomorrow while payday is overdue. */
  cycleEnd: localDateSchema,
  /** Payday has passed without a paycheck. */
  overdue: z.boolean(),
  daysLeft: z.int().min(1),
  /** On-budget money minus unpaid reserved bills, now. */
  available: moneySchema,
  /** On-budget balances now. */
  onBudget: moneySchema,
  /** Unpaid reserved bills now; always exactly `onBudget − available`. */
  reserved: moneySchema,
  /** The part of `reserved` that is unpaid bills. */
  reservedBills: moneySchema,
  /** The part of `reserved` that is owed to people (IOUs); `reservedBills + reservedIous = reserved`. */
  reservedIous: moneySchema,
  /** Available before today's spending. */
  startOfDay: moneySchema,
  /** Spending that counts against today; what is spread is not in it. */
  spentToday: moneySchema,
  /** Today's spending that is spread over the days left (ADR 0054). */
  spreadToday: moneySchema,
  /** Today's payments linked to a bill, which `spentToday` leaves out. */
  billsPaidToday: moneySchema,
  /** The start of the day split over the days left, rounded down. */
  todayAllowance: moneySchema,
  leftToday: moneySchema,
  /** `dailyBase` split over the days left, rounded down. */
  liveDaily: moneySchema,
  /** What the daily number divides (docs/domain.md "Daily usable"). */
  dailyMode: z.enum(['free', 'pool-minus-bills', 'daily-budgets']),
  /** Set-aside budgets' holds, kept out of the daily number. */
  held: moneySchema,
  /**
   * The figure `liveDaily` splits: `available − held` in the free-money
   * mode, `available` in pool-minus-bills, the daily budgets' left in
   * daily-budgets.
   */
  dailyBase: moneySchema,
  /** Spending since the cycle opened, today included. */
  cycleSpent: moneySchema,
  /**
   * `cycleSpent` without payments linked to a bill, reconcile adjustments
   * and spread spending, which still lower `available`: what the pace reads.
   */
  paceSpent: moneySchema,
  /** The cycle's spending that was spread; `cycleSpent` counts it too. */
  cycleSpread: moneySchema,
  /** The open cycle's on-budget start split into its parts. */
  allocation: cycleAllocationSchema,
  /**
   * Even pace by the end of today less `paceSpent` and `cycleSpread`:
   * positive is under pace, negative is over. The same pace as today's row of `/v1/cycles/.../days`.
   */
  paceDiff: moneySchema,
  /**
   * When spending is over the pace: what to keep each day to, from tomorrow
   * through `until`, to be back on it. It is advice beside the daily number
   * and changes no figure. Null when it is not over, or no day or money
   * is left.
   */
  catchUp: z
    .object({
      perDay: moneySchema,
      days: z.int().positive(),
      until: localDateSchema,
      /** It is the daily number itself, through to payday. */
      byNumber: z.boolean(),
    })
    .nullable(),
  /**
   * `todayAllowance` less yesterday's allowance (as of yesterday's start):
   * positive means today's number is higher. Null on the first day of the
   * ledger.
   */
  allowanceChange: moneySchema.nullable(),
  /**
   * Due dates on or before today that are not paid or skipped, those of
   * earlier cycles included, earliest first.
   */
  billsDue: z.array(
    z.object({
      billId: idSchema,
      name: z.string(),
      dueOn: localDateSchema,
      /** What is still to pay, in the currency of its account. */
      amount: moneySchema,
      /** What parts have paid toward it; left out when nothing has. */
      partPaid: moneySchema.optional(),
      /** What the bill charges in another currency, if it has a price. */
      price: moneySchema.nullable(),
    }),
  ),
  /**
   * Every due date of this cycle, whether paid, skipped or open, and those of
   * earlier cycles that are still open or were settled in this one; earliest
   * first.
   */
  cycleBills: z.array(
    z.object({
      billId: idSchema,
      dueOn: localDateSchema,
      /** What it took once paid; what is still to pay while it is open. */
      amount: moneySchema,
      /** What parts have paid toward an open one; left out otherwise. */
      partPaid: moneySchema.optional(),
      /** When it was settled; null unless it was. */
      paidOn: localDateSchema.nullable(),
      /** When it was skipped; null unless it was. Both null: still reserved. */
      skippedOn: localDateSchema.nullable(),
    }),
  ),
  /** Currencies without a rate to the default one, left out of the figures. */
  missingRates: z.array(currencyCodeSchema),
});
export type TodayView = z.infer<typeof todaySchema>;

export const cycleParamSchema = z.object({ openedOn: localDateSchema });

export const categorySummaryQuerySchema = z.object({
  /** `cycle` (the default) follows paydays; `month` is a calendar month. */
  period: z.enum(['cycle', 'month']).default('cycle'),
  /** For `cycle`: the day the cycle opened. Defaults to the open cycle. */
  cycle: localDateSchema.optional(),
  /** For `month`: `YYYY-MM`. Defaults to the current month. */
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
    .optional(),
  /**
   * Also return `series`: spending per category for this many consecutive
   * periods (cycles or months, as `period`), ending with the selected one.
   */
  series: z.coerce.number().int().min(1).max(24).optional(),
});

const categoryAmountSchema = z.object({
  categoryId: idSchema.nullable(),
  amount: moneySchema,
});

const categoryGroupSchema = categoryAmountSchema.extend({
  /**
   * The group's share of the period's total in basis points (10 000 is all
   * of it); 0 when the amount or the total is not positive. Largest-remainder
   * rounding, so the groups add up to 10 000 when none is negative.
   */
  shareBp: z.int().min(0).max(10000),
  /** Subcategories with figures, largest first; what was booked on the parent itself is listed under the parent's own id. */
  children: z.array(
    categoryAmountSchema.extend({
      /** The child's share of the period's total in basis points; the children add up to the group's `shareBp` when none is negative. */
      shareBp: z.int().min(0).max(10000),
    }),
  ),
});

const periodSchema = z.object({ from: localDateSchema, to: localDateSchema });

/**
 * Spending per top-level category across consecutive periods, oldest first.
 * Each point is what the single-period summary gives for that period: a
 * subcategory counts in its parent, amounts are in the default currency at
 * the rate on the period's `to`. `points` and `totals` line up with `periods`.
 */
export const categorySeriesSchema = z.object({
  periods: z.array(periodSchema),
  /** Largest total across the periods first; zero where nothing was booked. */
  groups: z.array(
    z.object({
      categoryId: idSchema.nullable(),
      points: z.array(moneySchema),
      /**
       * The mean of `points` over every period, the running one and zero
       * periods included, rounded down.
       */
      average: moneySchema,
      /**
       * The last period against `average` in basis points (1200 is 12%
       * above), signed and truncated toward zero; null with one period or an
       * average that is not positive.
       */
      changeBp: z.int().nullable(),
    }),
  ),
  /** Everything spent per period. */
  totals: z.array(moneySchema),
  /** The mean of `totals` over every period, rounded down. */
  totalAverage: moneySchema,
  /** Currencies without a rate in at least one period, left out. */
  missingRates: z.array(currencyCodeSchema),
});
export type CategorySeriesView = z.infer<typeof categorySeriesSchema>;

/**
 * Spending and income per top-level category for a period, subcategories
 * rolled up (FR-W2). Amounts are in the default currency, each entry at what
 * it cost on its own day (ADR 0050); groups and their children are largest
 * first.
 */
export const categorySummarySchema = z.object({
  period: z.enum(['cycle', 'month']),
  from: localDateSchema,
  to: localDateSchema,
  spending: z.array(categoryGroupSchema),
  /** Earnings: categories of class `earned` or `passive`. */
  income: z.array(categoryGroupSchema),
  /** Gifts and refunds: categories of class `gift` or `refund`. */
  otherInflows: z.array(categoryGroupSchema),
  /**
   * Expenses paid with outside money (`funding`), apart from `spending` and
   * shown muted; the groups are the same shape.
   */
  outsideSpending: z.array(categoryGroupSchema),
  /** All spending in the period: the sum of the `spending` groups. */
  spendingTotal: moneySchema,
  /** The sum of the `outsideSpending` groups. */
  outsideSpendingTotal: moneySchema,
  /**
   * What balance adjustments added (negative: took) in the period; in no
   * other total, and left out when zero.
   */
  adjustmentsTotal: moneySchema.optional(),
  /** All earnings in the period: the sum of the `income` groups. */
  incomeTotal: moneySchema,
  /** All other inflows: the sum of the `otherInflows` groups. */
  otherInflowsTotal: moneySchema,
  /**
   * Days the average runs over: from `from` to the earlier of `to` and
   * today, both counted (at least 1), so a running period is not diluted
   * by days that have not happened.
   */
  days: z.int().min(1),
  /** `spendingTotal` per day over `days`, rounded down. */
  dailyAverage: moneySchema,
  /**
   * What the period added to the off-budget accounts (net of withdrawals;
   * an account opened in the period adds nothing), at the rate on `to`.
   */
  saved: moneySchema,
  /** Currencies without a rate on `to`, left out of the figures. */
  missingRates: z.array(currencyCodeSchema),
  /** Only when `series` was requested. */
  series: categorySeriesSchema.optional(),
});
export type CategorySummaryView = z.infer<typeof categorySummarySchema>;

const groupTotalsSchema = z.object({ on: moneySchema, off: moneySchema });

/**
 * A cycle's snapshot (FR-C1), computed from the ledger when read. Amounts
 * are in the default currency: balances at the rate on `lastDay`, spending
 * and income as each entry cost on its own day (ADR 0050).
 */
export const cycleSummarySchema = z.object({
  openedOn: localDateSchema,
  /** The paycheck that opened it; null for the first cycle. */
  openedBy: idSchema.nullable(),
  /** The day the next cycle opened; null for the current cycle. */
  closedOn: localDateSchema.nullable(),
  /**
   * The last day it covers: the day it closed (up to the paycheck that
   * closed it, ADR 0039), or today.
   */
  lastDay: localDateSchema,
  payday: localDateSchema,
  /** Earnings: `earned` and `passive` income. */
  income: moneySchema,
  /** Gifts and refunds: money that came in but was not earned. */
  otherInflows: moneySchema,
  /**
   * Every entry in an expense category, whichever account paid, less the
   * expenses paid with outside money.
   */
  spending: moneySchema,
  /** Expenses paid with outside money, apart from `spending`. */
  outsideSpending: moneySchema,
  /**
   * What balance adjustments added (negative: took), in neither `income`
   * nor `spending`; left out when zero.
   */
  adjustments: moneySchema.optional(),
  /** Available budget just before the closing paycheck, or at the end of today. */
  leftover: moneySchema,
  /** Change in the off-budget total over the cycle. */
  savingsNetChange: moneySchema,
  /**
   * `savingsNetChange` over earnings (`income`) in hundredths of a percent, rounded
   * half to even; null when the cycle had no income.
   */
  savingsRate: z.int().nullable(),
  /** The off-budget total just before the closing paycheck, or at the end of today. */
  offBudgetClosing: moneySchema,
  /** An entry dated in it was recorded after it closed. */
  amended: z.boolean(),
  /** Currencies without a rate on `lastDay`, left out of the figures. */
  missingRates: z.array(currencyCodeSchema),
});
export type CycleSummaryView = z.infer<typeof cycleSummarySchema>;

export const cycleListSchema = z.object({
  /** Newest first; the current cycle comes first. */
  cycles: z.array(cycleSummarySchema),
});
export type CycleListView = z.infer<typeof cycleListSchema>;

const categoryTotalSchema = z.object({
  /** A merged category counts as the one it was merged into. */
  categoryId: idSchema.nullable(),
  amount: moneySchema,
});

export const cycleDetailSchema = cycleSummarySchema.extend({
  /** Just before its opening paycheck, plus accounts opened during it. */
  opening: groupTotalsSchema,
  /** Just before its closing paycheck, or at the end of today. */
  closing: groupTotalsSchema,
  /** Largest first. */
  incomeByCategory: z.array(categoryTotalSchema),
  spendingByCategory: z.array(categoryTotalSchema),
  outsideByCategory: z.array(categoryTotalSchema),
  /**
   * For charts: the six largest spending categories, and the rest summed
   * into one (null when at most one was left, which is then in `top`).
   */
  spendingTop: z.object({
    top: z.array(categoryTotalSchema),
    other: z
      .object({ count: z.number().int().min(2), amount: moneySchema })
      .nullable(),
  }),
  /** Entries dated in the cycle that were recorded after it closed. */
  amendments: z.array(
    z.object({
      transactionId: idSchema,
      kind: transactionKindSchema,
      occurredOn: localDateSchema,
      recordedAt: z.iso.datetime(),
      note: z.string().nullable(),
    }),
  ),
});
export type CycleDetailView = z.infer<typeof cycleDetailSchema>;

export const cycleDaySchema = z.object({
  date: localDateSchema,
  /** Pace spending dated that day; null after today. */
  spent: moneySchema.nullable(),
  /**
   * Pace and spread spending from the cycle's first day through `date`; null
   * after today.
   */
  cumulativeSpent: moneySchema.nullable(),
  /** Even-pace cumulative spending by the end of `date`, rounded down. */
  pace: moneySchema,
  /**
   * The even pace of this one day, rounded down. Spread spending lowers it
   * from its own day on, never for a day before it.
   */
  dailyPace: moneySchema,
  /** Available budget at the end of `date`; null after today. */
  availableEnd: moneySchema.nullable(),
  /** That day's allowance as of its start; null after today. */
  allowance: moneySchema.nullable(),
  /**
   * Expected `cumulativeSpent`: a smoothed, weekday-adjusted daily
   * rate carried forward; null before today. Today's row equals
   * `cumulativeSpent`.
   */
  forecast: moneySchema.nullable(),
  /** Lower 80% bound of `forecast`; null where it is. */
  forecastLow: moneySchema.nullable(),
  /** Upper 80% bound of `forecast`; null where it is. */
  forecastHigh: moneySchema.nullable(),
});
export type CycleDayView = z.infer<typeof cycleDaySchema>;

export const cycleDayListSchema = z.object({
  /** From the day the cycle opened to the day before payday, or through today while payday is overdue. */
  days: z.array(cycleDaySchema),
  /**
   * What the pace line divides: pace and spread spending so far plus what is
   * available.
   */
  budget: moneySchema,
  /** Currencies without a rate to the default one, left out of the figures. */
  missingRates: z.array(currencyCodeSchema),
});
export type CycleDayListView = z.infer<typeof cycleDayListSchema>;

export const accountHistoryQuerySchema = z.object({
  /** How many days back, today included. */
  days: z.coerce.number().int().min(7).max(365).default(30),
});

export const accountHistorySchema = z.object({
  /** One point per day, oldest first, ending today. */
  points: z.array(
    z.object({
      date: localDateSchema,
      /** End-of-day balance in the account's currency. */
      balance: moneySchema,
    }),
  ),
});
export type AccountHistoryView = z.infer<typeof accountHistorySchema>;

export const exchangeRateSchema = z.object({
  id: idSchema,
  base: currencyCodeSchema,
  quote: currencyCodeSchema,
  /** Units of `quote` one unit of `base` buys. */
  rate: rateSchema,
  /** Used for figures on and after this day, until a later rate. */
  asOf: localDateSchema,
  source: z.enum(['manual', 'implied']),
  createdAt: z.iso.datetime(),
});
export type ExchangeRateView = z.infer<typeof exchangeRateSchema>;

export const exchangeRateListSchema = z.object({
  rates: z.array(exchangeRateSchema),
});

export const listRatesQuerySchema = z.object({
  /** Rates between these currencies, quoted either way round. */
  currency: currencyCodeSchema.optional(),
});

export const createRateBodySchema = z
  .object({
    base: currencyCodeSchema,
    quote: currencyCodeSchema,
    rate: rateSchema,
    /** Today when omitted. */
    asOf: localDateSchema.optional(),
  })
  .refine((body) => body.base !== body.quote, {
    error: 'The two currencies must differ',
    path: ['quote'],
  });

export const billPaymentSchema = z.object({
  /** The due date this pays, wholly or in part. */
  dueOn: localDateSchema,
  paidOn: localDateSchema,
  /** The entry that paid it, if one is linked. */
  transactionId: idSchema.nullable(),
  /** The entry was recorded with the mark; undoing the mark undoes it. */
  recorded: z.boolean(),
  /**
   * How much of the entry went to this due date, when that was stated (a
   * part, or one line of an entry that paid several); left out of a mark
   * that settles the due date with the whole entry.
   */
  amount: moneySchema.optional(),
  /**
   * What went to this due date: `amount`, or all the linked entry took from
   * the bill's account; null when nothing is linked or the entry was undone.
   */
  paid: moneySchema.nullable(),
  /** The foreign price the linked entry recorded, if any. */
  price: moneySchema.nullable(),
});

export const billSchema = z.object({
  id: idSchema,
  name: z.string(),
  /**
   * In the currency of the account it is paid from. For a bill with a
   * price, the estimate reserved until the first payment.
   */
  amount: moneySchema,
  /**
   * What the bill charges in another currency, such as a subscription
   * priced in USD. The bill then reserves what its latest payment took.
   */
  price: moneySchema.nullable(),
  /** What the next unpaid due date sets aside, in the account's currency. */
  reserve: moneySchema,
  accountId: idSchema,
  /** The expense category a payment is recorded under. */
  categoryId: idSchema.nullable(),
  /**
   * The wanted day of the month; shorter months use their last day. Null
   * for a bill due every so many weeks.
   */
  dueDay: z.int().min(1).max(31).nullable(),
  /** How often it falls due from now on. */
  schedule: billScheduleViewSchema,
  /** The next due date, today at the earliest, that is not paid or skipped. */
  nextDueOn: localDateSchema.nullable(),
  /** Inactive bills are not reserved. */
  active: z.boolean(),
  payments: z.array(billPaymentSchema),
  /** Due dates the user said will not be paid. */
  skips: z.array(
    z.object({ dueOn: localDateSchema, skippedOn: localDateSchema }),
  ),
  createdAt: z.iso.datetime(),
});
export type BillView = z.infer<typeof billSchema>;

export const billListSchema = z.object({ bills: z.array(billSchema) });

const billPriceSchema = moneySchema.refine((m) => m.amountMinor > 0, {
  error: 'A bill price is greater than zero',
});

export const createBillBodySchema = z
  .object({
    name: nameSchema,
    amount: moneySchema.refine((m) => m.amountMinor > 0, {
      error: 'A bill amount is greater than zero',
    }),
    /** In a currency other than the account's. */
    price: billPriceSchema.optional(),
    accountId: idSchema,
    /** One of the user's expense categories. */
    categoryId: idSchema.optional(),
    /** Every month on this day. Give this or `schedule`. */
    dueDay: z.int().min(1).max(31).optional(),
    schedule: billScheduleInputSchema.optional(),
  })
  .refine((b) => (b.dueDay === undefined) !== (b.schedule === undefined), {
    error: 'Give a due day or a schedule, not both',
    path: ['schedule'],
  });

export const updateBillBodySchema = z
  .object({
    name: nameSchema.optional(),
    amount: moneySchema
      .refine((m) => m.amountMinor > 0, {
        error: 'A bill amount is greater than zero',
      })
      .optional(),
    /** null removes the price; the bill then reserves its amount. */
    price: billPriceSchema.nullable().optional(),
    /** Moves the day of a monthly or yearly bill. */
    dueDay: z.int().min(1).max(31).optional(),
    /** A new schedule; due dates up to today stay as they were. */
    schedule: billScheduleInputSchema.optional(),
    /** Moves the bill to another open account, in the amount's currency. */
    accountId: idSchema.optional(),
    categoryId: idSchema.nullable().optional(),
    active: z.boolean().optional(),
  })
  .refine((body) => Object.values(body).some((v) => v !== undefined), {
    error: 'Change at least one field',
  })
  .refine((b) => b.dueDay === undefined || b.schedule === undefined, {
    error: 'Give a due day or a schedule, not both',
    path: ['schedule'],
  });

/** The next due date a schedule would give, before it is saved. */
export const billSchedulePreviewBodySchema = z.object({
  /** The bill being changed; left out for a new one. */
  billId: idSchema.optional(),
  schedule: billScheduleInputSchema,
});
export type BillSchedulePreviewBody = z.infer<
  typeof billSchedulePreviewBodySchema
>;
export const billSchedulePreviewSchema = z.object({
  nextDueOn: localDateSchema.nullable(),
});

export const createBillPaymentBodySchema = z
  .object({
    dueOn: localDateSchema,
    /** The linked entry's date, or today, when omitted. */
    paidOn: localDateSchema.optional(),
    /**
     * Links an entry already recorded instead of `paid`: one in effect that
     * took money out of the bill's account and pays no other due date.
     */
    transactionId: idSchema.optional(),
    /**
     * Records the payment as an expense from the bill's account, dated
     * `paidOn`: what it took, in the account's currency.
     */
    paid: moneySchema
      .refine((m) => m.amountMinor > 0, {
        error: 'A payment is greater than zero',
      })
      .optional(),
    /** The price the entry records with `paid`; the bill's when omitted. */
    price: billPriceSchema.optional(),
    /** The entry's category; the bill's when omitted. */
    categoryId: idSchema.optional(),
    /**
     * This pays only a part: the due date stays open, with the rest
     * reserved, until the parts reach what it amounts to. Left out, the
     * payment settles the due date whatever its amount.
     */
    part: z.boolean().optional(),
  })
  .refine(
    (body) => (body.paid === undefined) !== (body.transactionId === undefined),
    {
      error: 'Give either paid or transactionId',
      path: ['paid'],
    },
  )
  .refine(
    (body) =>
      body.paid !== undefined ||
      (body.price === undefined && body.categoryId === undefined),
    { error: 'price and categoryId need paid', path: ['paid'] },
  );

/**
 * One entry that pays several due dates, of one bill or several, all paid
 * from the same account.
 */
export const createCombinedBillPaymentBodySchema = z.object({
  lines: z
    .array(
      z.object({
        billId: idSchema,
        dueOn: localDateSchema,
        /** How much of the entry goes to this due date. */
        amount: moneySchema.refine((m) => m.amountMinor > 0, {
          error: 'A payment is greater than zero',
        }),
        /** Leaves the due date open until the parts reach its amount. */
        part: z.boolean().optional(),
      }),
    )
    .min(2)
    .max(20),
  /** The linked entry's date, or today, when omitted. */
  paidOn: localDateSchema.optional(),
  /**
   * Links an entry already recorded instead of recording one; the amounts
   * must add up to what it took from the bills' account.
   */
  transactionId: idSchema.optional(),
});
export type CreateCombinedBillPaymentBody = z.input<
  typeof createCombinedBillPaymentBodySchema
>;
export const combinedBillPaymentSchema = z.object({
  /** The entry that paid them. */
  transactionId: idSchema,
  bills: z.array(billSchema),
});

export const createBillSkipBodySchema = z.object({ dueOn: localDateSchema });

export const billPaymentParamSchema = z.object({
  id: idSchema,
  dueOn: localDateSchema,
});

export const unpayBillQuerySchema = z.object({
  /** Keep an entry recorded with the mark: only unlink it. */
  keepEntry: z.enum(['true', 'false']).optional(),
  /** Undo only what this entry paid, not every part of the due date. */
  transactionId: idSchema.optional(),
});

/** An entry that could have paid a bill due date. */
export const billMatchEntrySchema = z.object({
  id: idSchema,
  occurredOn: localDateSchema,
  note: z.string().nullable(),
  payee: z.string().nullable(),
  /** What it took from the bill's account. */
  amount: moneySchema,
});
export type BillMatchEntryView = z.infer<typeof billMatchEntrySchema>;

/** A logged expense that looks like the payment of an open due date. */
export const billMatchSchema = z.object({
  billId: idSchema,
  billName: z.string(),
  dueOn: localDateSchema,
  entry: billMatchEntrySchema,
});
export type BillMatchView = z.infer<typeof billMatchSchema>;

export const billMatchListSchema = z.object({
  matches: z.array(billMatchSchema),
});

export const billCandidatesQuerySchema = z.object({ dueOn: localDateSchema });

/** The entries that can be linked to one open due date. */
export const billCandidatesSchema = z.object({
  /** Those that look like its payment, nearest first. */
  likely: z.array(billMatchEntrySchema),
  /** The other linkable ones closest to its amount. */
  others: z.array(billMatchEntrySchema),
});
export type BillCandidatesView = z.infer<typeof billCandidatesSchema>;

export const createBillDismissalBodySchema = z.object({
  dueOn: localDateSchema,
  transactionId: idSchema,
});
export type CreateBillDismissalBody = z.input<
  typeof createBillDismissalBodySchema
>;

export type UpdateLedgerSettingsBody = z.input<
  typeof updateLedgerSettingsBodySchema
>;
export type CreateCategoryBody = z.input<typeof createCategoryBodySchema>;
export type UpdateCategoryBody = z.input<typeof updateCategoryBodySchema>;
export type CreateRateBody = z.input<typeof createRateBodySchema>;
export type CreateBillBody = z.input<typeof createBillBodySchema>;
export type UpdateBillBody = z.input<typeof updateBillBodySchema>;
export type CreateBillPaymentBody = z.input<typeof createBillPaymentBodySchema>;

export const reconcileResultSchema = z.object({
  on: localDateSchema,
  stated: moneySchema,
  /** The ledger's balance at the end of `on`, before any adjustment. */
  ledgerBalance: moneySchema,
  /** stated − ledgerBalance. */
  difference: moneySchema,
  /** False while a difference is left unadjusted; nothing was recorded. */
  reconciled: z.boolean(),
  adjustment: transactionSchema.nullable(),
});
export type ReconcileResultView = z.infer<typeof reconcileResultSchema>;

/**
 * The calendar's range: `from` through `to`, at most 62 days. Both or
 * neither; the current calendar month when neither is given.
 */
export const calendarQuerySchema = z
  .object({ from: localDateSchema.optional(), to: localDateSchema.optional() })
  .refine((q) => (q.from === undefined) === (q.to === undefined), {
    error: 'Give both from and to, or neither',
    path: ['from'],
  });

export const calendarDaySchema = z.object({
  date: localDateSchema,
  /** Spending dated that day, linked bill payments left out; null after today. */
  spent: moneySchema.nullable(),
  /** 0 for nothing spent up to 4 for the busiest day of the range; null after today. */
  heat: z.int().min(0).max(4).nullable(),
  /**
   * Expenses paid with outside money dated that day, apart from `spent` and
   * out of the heat; null after today.
   */
  outsideSpent: moneySchema.nullable(),
  /** Bills due that day. */
  bills: z.array(
    z.object({ billId: idSchema, amount: moneySchema, paid: z.boolean() }),
  ),
  /** A paycheck is expected, or arrived, that day. */
  payday: z.boolean(),
  /** Unsettled IOUs that fall due that day. */
  ious: z.array(
    z.object({
      iouId: idSchema,
      person: z.string(),
      direction: z.enum(['owed-to-me', 'owed-by-me']),
      outstanding: moneySchema,
    }),
  ),
});

export const calendarSchema = z.object({
  from: localDateSchema,
  to: localDateSchema,
  today: localDateSchema,
  days: z.array(calendarDaySchema),
  /** The most spent on one day in the range. */
  peak: moneySchema,
  missingRates: z.array(currencyCodeSchema),
});
export type CalendarView = z.infer<typeof calendarSchema>;
export type CalendarDayView = z.infer<typeof calendarDaySchema>;
