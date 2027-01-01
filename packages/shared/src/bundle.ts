import { z } from 'zod';
import { budgetPeriodRuleSchema, dailyModeSchema } from './budgets.ts';
import { categoryColourSchema, categoryIconSchema } from './category-style.ts';
import { localDateSchema, localTimeSchema } from './dates.ts';
import { iouDirectionSchema } from './ious.ts';
import { recurringModeSchema } from './recurring.ts';
import { billScheduleSchema } from './schedule.ts';
import { statementLimits } from './statements.ts';
import { fundingSchema } from './ledger.ts';
import {
  budgetGroupSchema,
  categoryCardsSchema,
  categoryKindSchema,
  createAccountBodySchema,
  entryTimesSchema,
  incomeClassSchema,
  paydayRuleSchema,
  payYourselfFirstSchema,
  reportPeriodSchema,
} from './ledger.ts';
import {
  currencyCodeSchema,
  moneySchema,
  rateSchema,
} from './money/schemas.ts';
import {
  appearanceSchema,
  CUSTOM_THEME_LIMIT,
  storedThemesSchema,
} from './theme/index.ts';

// The import bundle, version 1 (docs/architecture.md "Import bundle"). Items
// refer to each other by name, as a person writes them: account names,
// category paths ("Fun", "Food/Coffee") and tag names. Every object is
// strict, so a later version can add fields without guessing.

/**
 * These only stop a wrong or broken file. A vault backup is restored through
 * the import, so a ledger that outgrows one has backups that cannot be used:
 * keep them far above any real ledger. An entry takes about 250 bytes.
 */
export const bundleLimits = {
  megabytes: 50,
  /** Entries, and the lists that grow with them or with the days in use. */
  transactions: 250_000,
  items: 1_000,
} as const;
export const maxBundleBytes = bundleLimits.megabytes * 1024 * 1024;

const nameSchema = z.string().trim().min(1).max(100);
const categoryNameSchema = nameSchema.refine((name) => !name.includes('/'), {
  error: 'A category name in a bundle cannot contain "/"',
});
/** "Top" or "Top/Child". */
const categoryPathSchema = z.string().trim().min(1).max(201);
const refSchema = z.string().trim().min(1).max(100);

const settingsSchema = z.strictObject({
  locale: z.string().trim().min(2).max(35).optional(),
  timeZone: z.string().trim().min(1).max(64).optional(),
  defaultCurrency: currencyCodeSchema.optional(),
  paydayRule: paydayRuleSchema.optional(),
  paydayDay: z.int().min(1).max(31).optional(),
  paydayOverride: localDateSchema.nullable().optional(),
  iouWriteOffAfterDays: z.int().min(1).max(3650).optional(),
  /** What the budgets need to come out as they did (ADR 0021). */
  countSavingsInDaily: z.boolean().optional(),
  budgetPeriod: budgetPeriodRuleSchema.optional(),
  dailyMode: dailyModeSchema.optional(),
  outsideConsumesBudgets: z.boolean().optional(),
  // An export writes the ones below only when they differ from the default,
  // so an earlier build still reads a ledger that does not use them.
  payYourselfFirst: payYourselfFirstSchema.optional(),
  emergencyMonths: z.int().min(1).max(24).optional(),
  entryTimes: entryTimesSchema.optional(),
  reportPeriod: reportPeriodSchema.optional(),
  categoryCards: categoryCardsSchema.optional(),
});

const categorySchema = z.strictObject({
  name: categoryNameSchema,
  /** A top-level category, declared in the bundle or already present. */
  parent: categoryNameSchema.optional(),
  /** Required for a new top-level category; a child takes its parent's. */
  kind: categoryKindSchema.optional(),
  /** New categories default to false; a match keeps its own. */
  isPaycheck: z.boolean().optional(),
  /**
   * Only used when the category is created; a match keeps its own unless
   * the import replaces the categories. Only an
   * income category can be anything but earned. Omitted, a new category
   * takes its parent's class, else `earned`.
   */
  incomeClass: incomeClassSchema.optional(),
  /**
   * Whether new spending here is spread over the days left (ADR 0054);
   * omitted, it follows the parent. Only used when the category is created
   * or the import replaces the categories.
   */
  spread: z.boolean().optional(),
  /**
   * Only used when the category is created; a match keeps its own unless
   * the import replaces the categories.
   */
  colour: categoryColourSchema.optional(),
  icon: categoryIconSchema.optional(),
});

/** A payee (ADR 0044), with the categories it brings. */
const payeeItemSchema = z.strictObject({
  name: nameSchema,
  expenseCategory: categoryPathSchema.optional(),
  incomeCategory: categoryPathSchema.optional(),
  archived: z.boolean().optional(),
});

const accountSchema = z.strictObject({
  ...createAccountBodySchema.shape,
  /** Archived once everything else is in; the balance must then be zero. */
  archived: z.boolean().optional(),
  /**
   * Later moves on or off budget, in order. `budgetGroup` above is the
   * group the account started in.
   */
  switches: z
    .array(
      z.strictObject({ on: localDateSchema, budgetGroup: budgetGroupSchema }),
    )
    .max(bundleLimits.items)
    .optional(),
  /**
   * Later moves into a pool, in order, by pool name (ADR 0021). Without
   * one, the account is in the pool of its budget group, which the
   * switches above change.
   */
  poolMoves: z
    .array(z.strictObject({ on: localDateSchema, pool: nameSchema }))
    .max(bundleLimits.items)
    .optional(),
});

/**
 * A pool. The two default pools (Budget, Savings) exist in every ledger, so
 * a pool with `defaultFor` stands for one of them and sets its name and
 * switch; the others are created.
 */
const poolSchema = z
  .strictObject({
    name: nameSchema,
    kind: z.enum(['spending', 'savings']),
    /** Defaults to true for spending pools and false for savings pools. */
    countsTowardDaily: z.boolean().optional(),
    archived: z.boolean().optional(),
    defaultFor: budgetGroupSchema.optional(),
    colour: categoryColourSchema.optional(),
    icon: categoryIconSchema.optional(),
  })
  .refine(
    (pool) =>
      pool.defaultFor === undefined ||
      (pool.kind === (pool.defaultFor === 'on' ? 'spending' : 'savings') &&
        pool.archived !== true &&
        (pool.defaultFor === 'off' || pool.countsTowardDaily !== false)),
    {
      error:
        'The Budget pool is for spending and always counts; the Savings pool is for savings; neither is archived',
      path: ['defaultFor'],
    },
  );

const budgetTargetSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('category'), category: categoryPathSchema }),
  z.strictObject({ kind: z.literal('tag'), tag: nameSchema }),
  /** The Buffer every ledger has; at most one. */
  z.strictObject({ kind: z.literal('buffer') }),
]);

/** What a budget plans from a day on, in the default currency. */
const budgetAmountSchema = z.strictObject({
  from: localDateSchema,
  amount: moneySchema.refine((m) => m.amountMinor >= 0, {
    error: 'The amount cannot be negative',
  }),
});

const budgetSchema = z
  .strictObject({
    name: nameSchema,
    target: budgetTargetSchema,
    /** Defaults to daily; the Buffer is always set aside. */
    mode: z.enum(['daily', 'set-aside']).optional(),
    /** Defaults to free for a daily budget, carry for a set-aside one. */
    leftover: z.enum(['free', 'carry']).optional(),
    /** Defaults to the earliest day in the bundle. */
    startedOn: localDateSchema.optional(),
    /** Set for a budget that ended; its earlier periods keep their figures. */
    endedOn: localDateSchema.optional(),
    /** In force from each day on; the first one is the planned amount. */
    amounts: z.array(budgetAmountSchema).min(1).max(bundleLimits.items),
  })
  .refine(
    (b) =>
      b.target.kind !== 'buffer' ||
      ((b.mode ?? 'set-aside') === 'set-aside' &&
        (b.leftover ?? 'carry') === 'carry' &&
        b.endedOn === undefined),
    {
      error: 'The Buffer is always set aside, carries over and is not ended',
      path: ['target'],
    },
  );

/** Free money, or a budget by name. */
const coverSourceSchema = z.union([
  z.literal('free'),
  z.strictObject({ budget: nameSchema }),
]);

const rateItemSchema = z
  .strictObject({
    base: currencyCodeSchema,
    quote: currencyCodeSchema,
    rate: rateSchema,
    asOf: localDateSchema,
  })
  .refine((rate) => rate.base !== rate.quote, {
    error: 'The two currencies must differ',
    path: ['quote'],
  });

const entryFields = {
  /** Lets a bill payment link to this entry; unique in the bundle. */
  ref: refSchema.optional(),
  occurredOn: localDateSchema,
  /**
   * The time of day, HH:MM.
   * Entries keep the order they have in the bundle within each day.
   */
  time: localTimeSchema.optional(),
  note: z.string().trim().min(1).max(500).optional(),
  tags: z.array(nameSchema).max(20).optional(),
};

const spendFields = {
  account: nameSchema,
  /** In the account's currency. */
  amount: moneySchema,
  /**
   * Give this or `lines`. A balance adjustment, the entry a reconciliation
   * names, may give neither.
   */
  category: categoryPathSchema.optional(),
  /** A split (FR-L5): each line in the category side's currency. */
  lines: z
    .array(
      z.strictObject({
        category: categoryPathSchema,
        amount: moneySchema,
        /** Spending only: as on the entry (ADR 0054). */
        spread: z.boolean().optional(),
      }),
    )
    .min(2)
    .max(20)
    .optional(),
  foreignAmount: moneySchema.optional(),
  /** By name; one `payees` does not declare is created. */
  payee: nameSchema.optional(),
  ...entryFields,
};

const oneCategorySide = (entry: {
  category?: string | undefined;
  lines?: unknown[] | undefined;
}) => entry.category === undefined || entry.lines === undefined;
const oneCategorySideError = {
  error: 'Give either category or lines',
  path: ['category'],
};

const positiveMoney = moneySchema.refine((m) => m.amountMinor > 0, {
  error: 'The amount must be greater than zero',
});

/** One person's line of an IOU entry. */
const iouPersonSchema = z.strictObject({
  /** Lets a later payment or write-off name this IOU; unique in the bundle. */
  ref: refSchema.optional(),
  person: nameSchema,
  amount: positiveMoney,
  dueOn: localDateSchema.optional(),
});

const transactionSchema = z.discriminatedUnion('kind', [
  // Lends, borrows or splits a bill (ADR 0024): the account pays or receives
  // the people's amounts, plus `ownShare` when it is a split bill.
  z.strictObject({
    kind: z.literal('iou'),
    direction: iouDirectionSchema,
    account: nameSchema,
    people: z.array(iouPersonSchema).min(1).max(20),
    ownShare: z
      .strictObject({
        amount: positiveMoney,
        category: categoryPathSchema,
        spread: z.boolean().optional(),
      })
      .optional(),
    /** Of a split bill, the entry that has `ownShare`. */
    payee: nameSchema.optional(),
    ...entryFields,
  }),
  // A payment that settles IOUs, each by the amount named.
  z.strictObject({
    kind: z.literal('iou_payment'),
    account: nameSchema,
    settles: z
      .array(z.strictObject({ iou: refSchema, amount: positiveMoney }))
      .min(1)
      .max(20),
    ...entryFields,
  }),
  // The remainder of an IOU owed to the user, written off as an expense.
  z.strictObject({
    kind: z.literal('iou_write_off'),
    iou: refSchema,
    category: categoryPathSchema,
    ...entryFields,
  }),
  z.strictObject({
    kind: z.literal('write_off'),
    account: nameSchema,
    /** The balance written off to Expenses; negative for a debt. */
    balance: moneySchema.refine((m) => m.amountMinor !== 0, {
      error: 'A write-off is not zero',
    }),
    ...entryFields,
  }),
  z
    .strictObject({
      kind: z.literal('expense'),
      ...spendFields,
      /** Paid with money that was never the user's to budget; own when omitted. */
      funding: fundingSchema.optional(),
      /**
       * Chosen for this entry: spread over the days left or not (ADR 0054).
       * Omitted, it follows its category. A split says it per line.
       */
      spread: z.boolean().optional(),
    })
    .refine(oneCategorySide, oneCategorySideError),
  z
    .strictObject({ kind: z.literal('income'), ...spendFields })
    .refine(oneCategorySide, oneCategorySideError),
  // Money back for a purchase (ADR 0045), named by the purchase's `ref`. It
  // has the purchase's categories, payee and funding, and may name no line.
  z.strictObject({
    kind: z.literal('refund'),
    purchase: refSchema,
    account: nameSchema,
    amount: positiveMoney,
    /** How a split purchase's categories share it; in proportion if left out. */
    lines: z
      .array(
        z.strictObject({ category: categoryPathSchema, amount: positiveMoney }),
      )
      .min(1)
      .max(20)
      .optional(),
    /** Of an income entry linked as a refund: what it was, for unlinking. */
    wasIncome: z
      .strictObject({
        category: categoryPathSchema,
        payee: nameSchema.optional(),
      })
      .optional(),
    ...entryFields,
  }),
  z.strictObject({
    kind: z.literal('transfer'),
    from: nameSchema,
    to: nameSchema,
    sent: moneySchema,
    received: moneySchema.optional(),
    category: categoryPathSchema.optional(),
    ...entryFields,
  }),
]);

const billAmountSchema = moneySchema.refine((m) => m.amountMinor > 0, {
  error: 'A payment is greater than zero',
});

const billSchema = z.strictObject({
  name: nameSchema,
  account: nameSchema,
  amount: moneySchema.refine((m) => m.amountMinor > 0, {
    error: 'A bill amount is greater than zero',
  }),
  /** What it charges in another currency than the account's. */
  price: moneySchema
    .refine((m) => m.amountMinor > 0, {
      error: 'A bill price is greater than zero',
    })
    .optional(),
  /** The expense category its payments are recorded under. */
  category: categoryPathSchema.optional(),
  dueDay: z.int().min(1).max(31),
  /**
   * Its due dates when they are not simply every month on `dueDay`: another
   * rhythm, a first date, or a change that kept earlier due dates.
   */
  schedule: billScheduleSchema.optional(),
  active: z.boolean().default(true),
  /**
   * Unpaid due dates carry over from this day. Left out when the latest day
   * in the bundle's entries, payments and skips would say the same.
   */
  carryFrom: localDateSchema.optional(),
  /** Due dates that will not be paid. */
  skips: z
    .array(
      z.strictObject({ dueOn: localDateSchema, skippedOn: localDateSchema }),
    )
    .max(bundleLimits.items)
    .optional(),
  payments: z
    .array(
      z
        .strictObject({
          dueOn: localDateSchema,
          paidOn: localDateSchema,
          /** The `ref` of the entry that paid it. */
          transaction: refSchema.optional(),
          /** The entry was recorded with the mark; undoing it undoes the entry. */
          recorded: z.boolean().optional(),
          /**
           * How much of the entry went to this due date: a part, or one line
           * of an entry that paid several. Left out of a whole mark.
           */
          amount: billAmountSchema.optional(),
          /** What the parts had to reach, once they did. */
          due: billAmountSchema.optional(),
        })
        .refine((p) => p.amount === undefined || p.transaction !== undefined, {
          error: 'An amount needs the entry that paid it',
          path: ['amount'],
        })
        .refine((p) => p.due === undefined || p.amount !== undefined, {
          error: '`due` goes with an amount',
          path: ['due'],
        }),
    )
    .max(bundleLimits.items)
    .default([]),
});

// A repeating income or transfer and what became of its due dates
// (docs/domain.md "Recurring entries").
const recurringFields = {
  amount: positiveMoney,
  note: z.string().trim().min(1).max(500).optional(),
  tags: z.array(nameSchema).max(20).optional(),
  mode: recurringModeSchema,
  schedule: billScheduleSchema,
  /** Due dates are open from this day. */
  since: localDateSchema,
  /** Auto-posting records due dates from this day. */
  autoFrom: localDateSchema.optional(),
  /** Due dates something happened to; none of them is auto-posted again. */
  dates: z
    .array(
      z
        .strictObject({
          dueOn: localDateSchema,
          /** `open` waits for the user. */
          outcome: z.enum(['logged', 'skipped', 'open']),
          /** The `ref` of the entry, of a logged date. */
          transaction: refSchema.optional(),
          /** It was auto-posted. */
          auto: z.literal(true).optional(),
        })
        .refine(
          (d) => (d.outcome === 'logged') === (d.transaction !== undefined),
          {
            error: 'A logged date names its entry, others name none',
            path: ['transaction'],
          },
        ),
    )
    .max(bundleLimits.items)
    .optional(),
};

const recurringItemSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('income'),
    account: nameSchema,
    category: categoryPathSchema,
    payee: nameSchema.optional(),
    ...recurringFields,
  }),
  z.strictObject({
    kind: z.literal('transfer'),
    from: nameSchema,
    to: nameSchema,
    received: positiveMoney.optional(),
    ...recurringFields,
  }),
]);

const reconciliationSchema = z.strictObject({
  account: nameSchema,
  on: localDateSchema,
  /** The bank's balance, in the account's currency. */
  stated: moneySchema,
  /** The ledger's balance at the end of `on` before any adjustment. */
  computed: moneySchema,
  /** The `ref` of the entry that adjusted the difference. */
  adjustment: refSchema.optional(),
  /**
   * The adjustment was given a category since, so the account stays
   * reconciled. Written only when so.
   */
  explained: z.literal(true).optional(),
});

/** How one expense's shortfall is covered, instead of the cover order. */
const coverOverrideSchema = z.strictObject({
  /** The `ref` of the expense or write-off. */
  transaction: refSchema,
  covers: z
    .array(z.strictObject({ source: coverSourceSchema, amount: positiveMoney }))
    .min(1)
    .max(bundleLimits.items),
});

/**
 * Part of a savings withdrawal that paid for an expense (ADR 0038). Both
 * entries carry a `ref`; core checks the link when it is imported.
 */
const withdrawalLinkSchema = z.strictObject({
  /** The `ref` of the transfer from savings. */
  withdrawal: refSchema,
  /** The `ref` of the expense it paid for. */
  expense: refSchema,
  /** In the currency of the withdrawal's inbound side. */
  amount: positiveMoney,
});

/** A savings goal (ADR 0021): on one account or one pool, by name. */
const goalItemSchema = z
  .strictObject({
    name: nameSchema,
    account: nameSchema.optional(),
    pool: nameSchema.optional(),
    target: positiveMoney,
    targetOn: localDateSchema.optional(),
    archived: z.boolean().optional(),
  })
  .refine(
    (goal) => (goal.account === undefined) !== (goal.pool === undefined),
    {
      error: 'Give either an account or a pool',
      path: ['account'],
    },
  );

/**
 * How a row of an imported bank statement is known again (ADR 0049): the
 * bank's id or a fingerprint, for an account. Without `transaction`, its
 * entry was deleted, and the row stays left out.
 */
const statementKeySchema = z
  .strictObject({
    account: nameSchema,
    transaction: refSchema.optional(),
    /** The day the statement's row gave. */
    date: localDateSchema,
    bankId: z.string().min(1).max(statementLimits.bankId).optional(),
    print: z.string().min(1).max(statementLimits.bankId).optional(),
  })
  .refine((key) => (key.bankId === undefined) !== (key.print === undefined), {
    error: 'Give either a bank id or a fingerprint',
    path: ['bankId'],
  });

function list<T extends z.ZodType>(item: T, max: number = bundleLimits.items) {
  return z.array(item).max(max).default([]);
}

export const bundleSchema = z.strictObject({
  format: z.literal('allotr.bundle'),
  version: z.literal(1),
  settings: settingsSchema.optional(),
  categories: list(categorySchema),
  // Left out of an export that has none, as `goals` is.
  payees: z.array(payeeItemSchema).max(bundleLimits.transactions).optional(),
  accounts: list(accountSchema),
  rates: list(rateItemSchema, bundleLimits.transactions),
  transactions: list(transactionSchema, bundleLimits.transactions),
  bills: list(billSchema),
  // Left out of an export that has none.
  recurring: z.array(recurringItemSchema).max(bundleLimits.items).optional(),
  reconciliations: list(reconciliationSchema, bundleLimits.transactions),
  pools: list(poolSchema),
  budgets: list(budgetSchema),
  /** The cover order, first source first; left out, core's default applies. */
  coverOrder: z.array(coverSourceSchema).max(bundleLimits.items).optional(),
  coverOverrides: list(coverOverrideSchema, bundleLimits.transactions),
  /** Savings withdrawals tied to the expenses they paid for. */
  withdrawalLinks: list(withdrawalLinkSchema, bundleLimits.transactions),
  // Left out of an export that has none, as the settings above.
  goals: z.array(goalItemSchema).max(bundleLimits.items).optional(),
  // Left out of an export that has none.
  statementKeys: z
    .array(statementKeySchema)
    .max(bundleLimits.transactions)
    .optional(),
  /** The theme mode and the theme for each scheme. */
  appearance: appearanceSchema.optional(),
  /** The user's own themes, by the id `appearance` names them with. */
  themes: storedThemesSchema.max(CUSTOM_THEME_LIMIT).optional(),
});
export type Bundle = z.infer<typeof bundleSchema>;
export type BundleTransaction = Bundle['transactions'][number];

export const exportFormatSchema = z.enum(['json', 'csv', 'beancount']);
export type ExportFormat = z.infer<typeof exportFormatSchema>;
export const exportQuerySchema = z.object({
  format: exportFormatSchema.default('json'),
});

export const importQuerySchema = z.object({
  /**
   * What becomes of the categories a new ledger starts with. `add` keeps
   * them all and their own look, and creates what the bundle lists besides.
   * `replace` is for restoring an export, which lists every category: the
   * others are removed unless the bundle uses them, and a match takes the
   * bundle's look and income class. A bundle that does not say `isPaycheck`
   * for each category it lists is not an export, and is added.
   */
  categories: z.enum(['add', 'replace']).default('add'),
});

export const importResultSchema = z.object({
  accounts: z.int(),
  categoriesCreated: z.int(),
  /** Bundle categories that matched one the user already had. */
  categoriesMatched: z.int(),
  rates: z.int(),
  tags: z.int(),
  transactions: z.int(),
  bills: z.int(),
  billPayments: z.int(),
  reconciliations: z.int(),
  /** IOUs created from `iou` entries, one per person. */
  ious: z.int().default(0),
  pools: z.int().default(0),
  budgets: z.int().default(0),
  coverOverrides: z.int().default(0),
  withdrawalLinks: z.int().default(0),
  goals: z.int().default(0),
  recurring: z.int().default(0),
});
export type ImportResult = z.infer<typeof importResultSchema>;
