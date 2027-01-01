import {
  accountId,
  categoryId,
  chartOf,
  deterministicId,
  payeeId,
  poolId,
  restore,
  systemAccountsNeeded,
  transactionId,
  type Account,
  type BudgetGroup,
  type Chart,
  type PayeeId,
  type Pool,
  type PoolSetup,
  type PostingDraft,
  type SystemRole,
  type Transaction,
  type TransactionId,
  type TransactionKind,
  type UserAccountKind,
} from '@allotr/core';
import {
  currencyCode,
  factEventTypes,
  localDate,
  localDateIn,
  localTime,
  money,
  parseRate,
  type CurrencyCode,
  type Funding,
  type LocalDate,
  type LocalTime,
} from '@allotr/shared';
import type { Kysely, Transaction as KyselyTransaction } from 'kysely';
import type { DB } from './schema.ts';
import { currentClient } from './client.ts';
import { placeNewEntry, type DayCache } from './entry-order.ts';
import { appendFactEvent, atomically } from './events.ts';
import { newId } from './ids.ts';
import { cachedLoad } from './ledger-cache.ts';
import { choiceOf, loadCategorySpreads, spreadOf } from './spread.ts';

// Persistence for the ledger. Rows are always read and written for one
// user (invariant 7); transactions and postings are only ever inserted
// (invariant 2). Core builds and checks every entry before it gets here.

export type Db = Kysely<DB> | KyselyTransaction<DB>;

export type TransactionSource = 'api' | 'import' | 'system';

const systemAccountKinds = {
  expenses: 'expense',
  income: 'income',
  opening: 'equity',
  conversion: 'equity',
  receivables: 'receivable',
  payables: 'payable',
} as const satisfies Record<SystemRole, string>;

const systemAccountNames = {
  expenses: 'Expenses',
  income: 'Income',
  opening: 'Equity:Opening',
  conversion: 'Equity:Conversion',
  receivables: 'Receivables',
  payables: 'Payables',
} as const satisfies Record<SystemRole, string>;

type AccountRow = {
  id: string;
  kind: string;
  system_role: string | null;
  budget_group: string | null;
  currency: string;
  archived: number;
};

function toAccount(row: AccountRow): Account {
  const base = {
    id: accountId(row.id),
    currency: currencyCode(row.currency),
    archived: row.archived === 1,
  };
  if (row.system_role === null) {
    return {
      ...base,
      kind: row.kind as UserAccountKind,
      systemRole: null,
      budgetGroup: row.budget_group as BudgetGroup,
    };
  }
  const role = row.system_role as SystemRole;
  return {
    ...base,
    kind: systemAccountKinds[role],
    systemRole: role,
    budgetGroup: null,
  };
}

export function loadChart(db: Db, userId: string): Promise<Chart> {
  return cachedLoad(db, userId, 'chart', null, () => readChart(db, userId));
}

async function readChart(db: Db, userId: string): Promise<Chart> {
  const rows = await db
    .selectFrom('accounts')
    .select([
      'id',
      'kind',
      'system_role',
      'budget_group',
      'currency',
      'archived',
    ])
    .where('user_id', '=', userId)
    .execute();
  return chartOf(rows.map(toAccount));
}

/**
 * Every committed transaction of a user, rebuilt through core. The result is
 * shared between requests and frozen (ledger-cache.ts); copy it to change it.
 */
export function loadLedger(
  db: Db,
  userId: string,
  chart: Chart,
): Promise<readonly Transaction[]> {
  return cachedLoad(db, userId, 'ledger', chart, () =>
    readLedger(db, userId, chart),
  );
}

async function readLedger(
  db: Db,
  userId: string,
  chart: Chart,
): Promise<readonly Transaction[]> {
  const [transactions, postings, spreads] = await Promise.all([
    db
      .selectFrom('transactions')
      .leftJoin(
        'transaction_ranks',
        'transaction_ranks.transaction_id',
        'transactions.id',
      )
      .selectAll('transactions')
      .select('transaction_ranks.sort_rank')
      .where('transactions.user_id', '=', userId)
      .execute(),
    db
      .selectFrom('postings')
      .select([
        'transaction_id',
        'account_id',
        'amount_minor',
        'currency',
        'category_id',
        'spread_choice',
      ])
      .where('user_id', '=', userId)
      .orderBy('transaction_id')
      .orderBy('position')
      .execute(),
    loadCategorySpreads(db, userId),
  ]);
  const outside = new Set(
    transactions.filter((t) => t.funding === 'outside').map((t) => t.id),
  );
  const legs = new Map<string, PostingDraft[]>();
  for (const row of postings) {
    const list = legs.get(row.transaction_id) ?? [];
    list.push({
      accountId: accountId(row.account_id),
      amount: money(row.amount_minor, row.currency),
      categoryId: row.category_id === null ? null : categoryId(row.category_id),
      ...(row.category_id !== null &&
      chart.get(accountId(row.account_id))?.systemRole === 'expenses'
        ? spreadOf(
            choiceOf(row.spread_choice),
            // Outside money was never in the daily number to begin with.
            !outside.has(row.transaction_id) && spreads(row.category_id),
          )
        : {}),
    });
    legs.set(row.transaction_id, list);
  }
  return transactions.map((row) =>
    restore(chart, {
      meta: {
        id: transactionId(row.id),
        occurredOn: localDate(row.occurred_on),
        occurredTime:
          row.occurred_time === null ? null : localTime(row.occurred_time),
        createdAt: row.created_at,
        sortRank: row.sort_rank,
        note: row.note,
        payeeId: row.payee_id === null ? null : payeeId(row.payee_id),
      },
      kind: row.kind as TransactionKind,
      postings: legs.get(row.id) ?? [],
      categoryId: row.category_id === null ? null : categoryId(row.category_id),
      reversesId:
        row.reverses_id === null ? null : transactionId(row.reverses_id),
      impliedRate:
        row.fx_rate_implied === null ? null : parseRate(row.fx_rate_implied),
      budgetSwitch:
        row.switch_account_id === null
          ? null
          : {
              accountId: accountId(row.switch_account_id),
              budgetGroup: row.switch_budget_group as BudgetGroup,
            },
    }),
  );
}

/** The id of a user's ledger (ADR 0034), from which seeded ids derive. */
export async function ledgerIdOf(db: Db, userId: string): Promise<string> {
  const row = await db
    .selectFrom('users')
    .select('ledger_id')
    .where('id', '=', userId)
    .executeTakeFirstOrThrow();
  return row.ledger_id;
}

// System accounts take `deterministicId(ledgerId, 'system-account:<role>:
// <currency>')`, so devices that create one on their own agree on its id (the
// key scheme is permanent, see seed.ts). Accounts created before ADR 0034
// keep their random ids. A preview in memory has no ledger id and uses
// random ones: it is never recorded.
function plannedSystemAccounts(
  userId: string,
  ledgerId: string | null,
  chart: Chart,
  currencies: Iterable<CurrencyCode>,
  now: Date,
  roles?: readonly SystemRole[],
) {
  const at = now.toISOString();
  const rows = systemAccountsNeeded(chart, currencies, roles).map(
    ({ role, currency }) => ({
      id:
        ledgerId === null
          ? newId()
          : deterministicId(ledgerId, `system-account:${role}:${currency}`),
      user_id: userId,
      name: `${systemAccountNames[role]}:${currency}`,
      kind: systemAccountKinds[role],
      system_role: role,
      budget_group: null,
      currency,
      created_at: at,
      updated_at: at,
    }),
  );
  const withRows =
    rows.length === 0
      ? chart
      : chartOf([
          ...chart.values(),
          ...rows.map((row) => toAccount({ ...row, archived: 0 })),
        ]);
  return { rows, chart: withRows };
}

/**
 * The chart with the balancing accounts that entries in these currencies
 * may need, in memory only: for working out what an entry would do
 * without recording it.
 */
export function withSystemAccounts(
  chart: Chart,
  currencies: Iterable<CurrencyCode>,
  now: Date,
  roles?: readonly SystemRole[],
): Chart {
  return plannedSystemAccounts('', null, chart, currencies, now, roles).chart;
}

/**
 * Creates the balancing accounts that entries in these currencies may need
 * and returns the chart including them.
 */
export async function ensureSystemAccounts(
  db: Db,
  userId: string,
  chart: Chart,
  currencies: Iterable<CurrencyCode>,
  now: Date,
  roles?: readonly SystemRole[],
): Promise<Chart> {
  if (systemAccountsNeeded(chart, currencies, roles).length === 0) return chart;
  const planned = plannedSystemAccounts(
    userId,
    await ledgerIdOf(db, userId),
    chart,
    currencies,
    now,
    roles,
  );
  await db.insertInto('accounts').values(planned.rows).execute();
  return planned.chart;
}

export type AppendOptions = Readonly<{
  source: TransactionSource;
  idempotencyKey?: string | null;
  /**
   * The entry this one replaces or brings back, whose place in the day it
   * keeps. A reversal keeps to its original without this.
   */
  placeAfter?: TransactionId;
  /** Whose money paid for an expense; `own` when omitted (migration 0023). */
  funding?: Funding;
  /** Days already read, for a caller that appends many (entry-order.ts). */
  days?: DayCache;
}>;

/** Inserts a committed transaction, its postings and its place in the day. */
export async function appendTransaction(
  db: Db,
  userId: string,
  transaction: Transaction,
  options: AppendOptions,
): Promise<void> {
  await atomically(db, (trx) =>
    appendTransactionRows(trx, userId, transaction, options),
  );
}

async function appendTransactionRows(
  db: Db,
  userId: string,
  transaction: Transaction,
  options: AppendOptions,
): Promise<void> {
  const client = options.source === 'api' ? currentClient() : null;
  const funding =
    transaction.kind === 'expense' ? (options.funding ?? 'own') : 'own';
  const postings = transaction.postings.map((posting) => ({
    id: newId(),
    accountId: posting.accountId,
    amountMinor: posting.amount.amountMinor,
    currency: posting.amount.currency,
    categoryId: posting.categoryId,
    ...(posting.spreadChoice === undefined
      ? {}
      : { spread: posting.spreadChoice }),
  }));
  await db
    .insertInto('transactions')
    .values({
      id: transaction.id,
      user_id: userId,
      kind: transaction.kind,
      occurred_on: transaction.occurredOn,
      occurred_time: transaction.occurredTime,
      created_at: transaction.createdAt,
      source: options.source,
      client,
      category_id: transaction.categoryId,
      note: transaction.note,
      payee_id: transaction.payeeId,
      funding,
      reverses_id: transaction.reversesId,
      idempotency_key: options.idempotencyKey ?? null,
      fx_rate_implied: transaction.impliedRate,
      switch_account_id: transaction.budgetSwitch?.accountId ?? null,
      switch_budget_group: transaction.budgetSwitch?.budgetGroup ?? null,
    })
    .execute();
  await placeNewEntry(
    db,
    userId,
    transaction,
    new Date(transaction.createdAt),
    options.placeAfter ?? transaction.reversesId ?? undefined,
    options.days,
  );
  if (postings.length > 0) {
    await db
      .insertInto('postings')
      .values(
        postings.map((posting, position) => ({
          id: posting.id,
          user_id: userId,
          transaction_id: transaction.id,
          account_id: posting.accountId,
          amount_minor: posting.amountMinor,
          currency: posting.currency,
          category_id: posting.categoryId,
          position,
          spread_choice:
            posting.spread === undefined ? null : posting.spread ? 1 : 0,
        })),
      )
      .execute();
  }
  // The full fact, postings included, in the same database transaction.
  await appendFactEvent(
    db,
    userId,
    transaction.reversesId === null
      ? factEventTypes.recorded
      : factEventTypes.reversed,
    {
      id: transaction.id,
      kind: transaction.kind,
      occurredOn: transaction.occurredOn,
      occurredTime: transaction.occurredTime,
      createdAt: transaction.createdAt,
      source: options.source,
      client,
      categoryId: transaction.categoryId,
      note: transaction.note,
      ...(transaction.payeeId === null ? {} : { payeeId: transaction.payeeId }),
      funding,
      reversesId: transaction.reversesId,
      idempotencyKey: options.idempotencyKey ?? null,
      impliedRate: transaction.impliedRate,
      switchAccountId: transaction.budgetSwitch?.accountId ?? null,
      switchBudgetGroup: transaction.budgetSwitch?.budgetGroup ?? null,
      postings,
    },
    new Date(transaction.createdAt),
  );
}

/** The user's local calendar day at `now` (code-style rule "Dates and time"). */
export async function userToday(
  db: Db,
  userId: string,
  now: Date,
): Promise<LocalDate> {
  const { tz } = await db
    .selectFrom('users')
    .select('tz')
    .where('id', '=', userId)
    .executeTakeFirstOrThrow();
  return localDateIn(now, tz);
}

export function newTransactionId() {
  return transactionId(newId());
}

/** Metadata for a new entry: a fresh ID and the current instant. */
export function newEntry(
  now: Date,
  occurredOn: LocalDate,
  note?: string | null,
  occurredTime?: LocalTime | null,
  payee?: PayeeId | null,
) {
  return {
    id: newTransactionId(),
    occurredOn,
    occurredTime: occurredTime ?? null,
    createdAt: now.toISOString(),
    note: note ?? null,
    payeeId: payee ?? null,
  };
}

type PoolRow = {
  id: string;
  name: string;
  kind: string;
  counts_toward_daily: number;
  default_for: string | null;
  archived: number;
};

export function poolOf(row: PoolRow): Pool {
  return {
    id: poolId(row.id),
    name: row.name,
    kind: row.kind === 'savings' ? 'savings' : 'spending',
    countsTowardDaily: row.counts_toward_daily === 1,
  };
}

export const poolColumns = [
  'id',
  'name',
  'kind',
  'counts_toward_daily',
  'default_for',
  'archived',
] as const;

/**
 * The user's pools and account moves as core reads them. Every pool is
 * included, archived ones too, so history keeps its meaning.
 */
export async function loadPoolSetup(
  db: Db,
  userId: string,
): Promise<PoolSetup> {
  const [pools, moves] = await Promise.all([
    db
      .selectFrom('pools')
      .select(poolColumns)
      .where('user_id', '=', userId)
      .orderBy('position')
      .orderBy('id')
      .execute(),
    db
      .selectFrom('pool_moves')
      .select(['id', 'account_id', 'pool_id', 'effective_on', 'created_at'])
      .where('user_id', '=', userId)
      .execute(),
  ]);
  const on = pools.find((p) => p.default_for === 'on');
  const off = pools.find((p) => p.default_for === 'off');
  if (on === undefined || off === undefined) {
    // Every user is seeded with both; losing one is a broken database.
    throw new Error('A user is missing a default pool.');
  }
  return {
    pools: pools.map(poolOf),
    defaults: { on: poolId(on.id), off: poolId(off.id) },
    moves: moves.map((m) => ({
      id: m.id,
      accountId: accountId(m.account_id),
      poolId: poolId(m.pool_id),
      effectiveOn: localDate(m.effective_on),
      createdAt: m.created_at,
    })),
  };
}
