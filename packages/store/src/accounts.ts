import {
  accountBalances,
  accountId,
  balanceHistory,
  balanceOf,
  budgetSwitch,
  creditAvailable,
  creditNextDue,
  dailyFiguresOn,
  groupsOn,
  leftTodayChange,
  opening,
  poolsOn,
  reconcileDue,
  totalOn,
  transfer,
  writeOff,
  type AccountId,
  type BudgetGroup,
  type Chart,
  type PoolInputs,
  type Transaction,
} from '@allotr/core';
import {
  addDays,
  formatMoney,
  localDateIn,
  money,
  type AccountHistoryView,
  type AccountListView,
  type ArchiveImpactView,
  type AccountView,
  type FigureView,
  type CurrencyCode,
  type LocalDate,
  type Money,
} from '@allotr/shared';
import { sql, type Kysely } from 'kysely';
import type { DB } from './schema.ts';
import { RequestProblem } from './domain-errors.ts';
import { readLedgerSettings } from './ledger-settings.ts';
import { loadRates } from './rates.ts';
import { uniquely } from './sqlite-errors.ts';
import {
  appendTransaction,
  ensureSystemAccounts,
  loadChart,
  loadLedger,
  loadPoolSetup,
  newEntry,
  userToday,
  withSystemAccounts,
  type Db,
  type TransactionSource,
} from './store.ts';
import { loadView } from './today.ts';
import { newId } from './ids.ts';

// Ledger accounts (FR-L2, FR-L3, FR-L8). Every query is scoped to the user;
// another user's account is reported as not found.

type UserAccountKind = AccountView['kind'];

function notFound(): RequestProblem {
  return new RequestProblem(
    404,
    'account_not_found',
    'There is no such account.',
  );
}

function nameTaken(): RequestProblem {
  return new RequestProblem(
    409,
    'account_name_taken',
    'Another open account already has this name.',
  );
}

type LedgerState = {
  chart: Chart;
  ledger: readonly Transaction[];
  today: LocalDate;
  /** What core reads to tell which pool and group each account is in. */
  pools: PoolInputs;
};

async function state(db: Db, userId: string, now: Date): Promise<LedgerState> {
  const chart = await loadChart(db, userId);
  const ledger = await loadLedger(db, userId, chart);
  const [today, setup, settings] = await Promise.all([
    userToday(db, userId, now),
    loadPoolSetup(db, userId),
    readLedgerSettings(db, userId),
  ]);
  return {
    chart,
    ledger,
    today,
    pools: {
      chart,
      ledger,
      pools: setup,
      settings: { countSavingsInDaily: settings.countSavingsInDaily },
    },
  };
}

/**
 * Each account's latest reconciled date: the balances matched, or the
 * difference was adjusted and the adjustment not taken back since, or
 * explained by giving it a category (ADR 0043).
 */
export async function lastReconciled(
  db: Db,
  userId: string,
): Promise<Map<string, LocalDate>> {
  const rows = await db
    .selectFrom('reconciliations as r')
    .leftJoin('transactions as undo', (join) =>
      join
        .onRef('undo.reverses_id', '=', 'r.adjustment_transaction_id')
        .onRef('undo.user_id', '=', 'r.user_id'),
    )
    .select(['r.account_id', sql<LocalDate>`max(r.on_date)`.as('on_date')])
    .where('r.user_id', '=', userId)
    .where((eb) =>
      eb.or([
        eb('r.stated_minor', '=', eb.ref('r.computed_minor')),
        eb('r.explained', '=', 1),
        eb.and([
          eb('r.adjustment_transaction_id', 'is not', null),
          eb('undo.id', 'is', null),
        ]),
      ]),
    )
    .groupBy('r.account_id')
    .execute();
  return new Map(rows.map((row) => [row.account_id, row.on_date]));
}

async function views(
  db: Db,
  userId: string,
  now: Date,
  filter: { id?: string; includeArchived?: boolean },
): Promise<AccountView[]> {
  let query = db
    .selectFrom('accounts')
    .select([
      'id',
      'name',
      'kind',
      'currency',
      'archived',
      'created_at',
      'colour',
      'icon',
      'credit_limit_minor',
      'due_day',
      'min_payment_minor',
      'subtype',
    ])
    .where('user_id', '=', userId)
    .where('system_role', 'is', null)
    .orderBy('created_at')
    // An import creates every account at one instant and gives it a random id,
    // so the row's place keeps the order they were added in.
    .orderBy(sql`rowid`);
  if (filter.id !== undefined) query = query.where('id', '=', filter.id);
  if (filter.includeArchived !== true && filter.id === undefined) {
    query = query.where('archived', '=', 0);
  }
  const rows = await query.execute();
  if (rows.length === 0) return [];

  const { ledger, today, pools } = await state(db, userId, now);
  const reconciled = await lastReconciled(db, userId);
  const balances = accountBalances(ledger);
  const groups = groupsOn(pools, today);
  const placed = poolsOn(pools, today);
  return rows.map((row) => {
    const id = accountId(row.id);
    const balance = balances.get(id) ?? money(0, row.currency);
    const limit =
      row.credit_limit_minor === null
        ? null
        : money(row.credit_limit_minor, row.currency);
    return {
      id: row.id,
      name: row.name,
      kind: row.kind as UserAccountKind,
      currency: row.currency as CurrencyCode,
      budgetGroup: groups.get(id) ?? 'on',
      poolId: placed.get(id) ?? '',
      balance,
      archived: row.archived === 1,
      createdAt: row.created_at,
      colour: row.colour as AccountView['colour'],
      icon: row.icon as AccountView['icon'],
      creditLimit: limit,
      creditAvailable: limit === null ? null : creditAvailable(limit, balance),
      dueDay: row.due_day,
      minPayment:
        row.min_payment_minor === null
          ? null
          : money(row.min_payment_minor, row.currency),
      subtype: row.subtype,
      nextDueOn:
        row.due_day === null ? null : creditNextDue(row.due_day, today),
      lastReconciledOn: reconciled.get(row.id) ?? null,
      reconcileDue: reconcileDue(
        {
          archived: row.archived === 1,
          lastReconciledOn: reconciled.get(row.id) ?? null,
        },
        today,
      ),
    };
  });
}

/**
 * The accounts, and the open ones' balances per budget group in the default
 * currency at today's rates, read in one transaction.
 */
export function listAccounts(
  db: Kysely<DB>,
  userId: string,
  now: Date,
  includeArchived: boolean,
): Promise<AccountListView> {
  return db.transaction().execute(async (trx) => {
    const [accounts, settings, rates, today] = await Promise.all([
      views(trx, userId, now, { includeArchived }),
      readLedgerSettings(trx, userId),
      loadRates(trx, userId),
      userToday(trx, userId, now),
    ]);
    const total = (group: BudgetGroup): FigureView => {
      const figure = totalOn(
        rates,
        accounts
          .filter((a) => !a.archived && a.budgetGroup === group)
          .map((a) => a.balance),
        settings.defaultCurrency,
        today,
      );
      return { amount: figure.amount, missingRates: [...figure.missingRates] };
    };
    const credit = totalOn(
      rates,
      accounts
        .filter((a) => !a.archived && a.kind === 'liability')
        .map((a) => a.balance),
      settings.defaultCurrency,
      today,
    );
    // Limit and available cover the same accounts (open credit accounts
    // with a limit), so available over limit is a fair bar.
    const limited = accounts.filter(
      (a) => !a.archived && a.kind === 'liability' && a.creditLimit !== null,
    );
    const figureOf = (amounts: readonly Money[]): FigureView => {
      const sum = totalOn(rates, amounts, settings.defaultCurrency, today);
      return { amount: sum.amount, missingRates: [...sum.missingRates] };
    };
    return {
      accounts,
      totals: {
        on: total('on'),
        off: total('off'),
        creditOwed: {
          amount: credit.amount,
          missingRates: [...credit.missingRates],
        },
        creditLimit: figureOf(limited.flatMap((a) => a.creditLimit ?? [])),
        creditAvailable: figureOf(
          limited.flatMap((a) => a.creditAvailable ?? []),
        ),
      },
    };
  });
}

export async function getAccount(
  db: Db,
  userId: string,
  id: string,
  now: Date,
): Promise<AccountView> {
  const [view] = await views(db, userId, now, { id });
  if (view === undefined) throw notFound();
  return view;
}

export type CreateAccount = Readonly<{
  name: string;
  kind: UserAccountKind;
  currency: CurrencyCode;
  budgetGroup: BudgetGroup;
  openingBalance?: Money | undefined;
  openedOn?: LocalDate | undefined;
  colour?: AccountView['colour'] | undefined;
  icon?: AccountView['icon'] | undefined;
  creditLimit?: Money | undefined;
  dueDay?: number | undefined;
  minPayment?: Money | undefined;
  subtype?: string | undefined;
}>;

function creditOnly(): RequestProblem {
  return new RequestProblem(
    400,
    'credit_only',
    'A credit limit, a due day and a minimum payment belong to credit accounts.',
  );
}

/**
 * A limit and a minimum payment are in the account's currency; limit, due day
 * and minimum payment are credit only.
 */
function checkCredit(
  kind: string,
  currency: string,
  credit: Readonly<{
    limit: Money | null | undefined;
    dueDay: number | null | undefined;
    minPayment: Money | null | undefined;
  }>,
): void {
  const { limit, dueDay, minPayment } = credit;
  if (limit == null && dueDay == null && minPayment == null) return;
  if (kind !== 'liability') throw creditOnly();
  if (limit != null && limit.currency !== currency) {
    throw new RequestProblem(
      400,
      'currency_mismatch',
      `The credit limit must be in ${currency}.`,
    );
  }
  if (minPayment != null && minPayment.currency !== currency) {
    throw new RequestProblem(
      400,
      'currency_mismatch',
      `The minimum payment must be in ${currency}.`,
    );
  }
}

/**
 * Inserts an account and its opening entry inside the caller's database
 * transaction.
 */
export async function insertAccount(
  db: Db,
  userId: string,
  input: CreateAccount,
  now: Date,
  source: TransactionSource,
): Promise<string> {
  const { openingBalance } = input;
  if (
    openingBalance !== undefined &&
    openingBalance.currency !== input.currency
  ) {
    throw new RequestProblem(
      400,
      'currency_mismatch',
      `The opening balance must be in ${input.currency}.`,
    );
  }
  checkCredit(input.kind, input.currency, {
    limit: input.creditLimit,
    dueDay: input.dueDay,
    minPayment: input.minPayment,
  });
  const id = newId();
  const at = now.toISOString();
  await uniquely(
    () =>
      db
        .insertInto('accounts')
        .values({
          id,
          user_id: userId,
          name: input.name,
          kind: input.kind,
          system_role: null,
          budget_group: input.budgetGroup,
          currency: input.currency,
          colour: input.colour ?? null,
          icon: input.icon ?? null,
          credit_limit_minor: input.creditLimit?.amountMinor ?? null,
          due_day: input.dueDay ?? null,
          min_payment_minor: input.minPayment?.amountMinor ?? null,
          subtype: input.subtype ?? null,
          created_at: at,
          updated_at: at,
        })
        .execute(),
    nameTaken,
  );
  if (openingBalance === undefined || openingBalance.amountMinor === 0) {
    return id;
  }
  const chart = await ensureSystemAccounts(
    db,
    userId,
    await loadChart(db, userId),
    [input.currency],
    now,
  );
  const on = input.openedOn ?? (await userToday(db, userId, now));
  const entry = opening(chart, newEntry(now, on), {
    accountId: accountId(id),
    amount: openingBalance,
  });
  await appendTransaction(db, userId, entry, { source });
  return id;
}

export async function createAccount(
  db: Kysely<DB>,
  userId: string,
  input: CreateAccount,
  now: Date,
): Promise<AccountView> {
  const id = await db
    .transaction()
    .execute((trx) => insertAccount(trx, userId, input, now, 'api'));
  return getAccount(db, userId, id, now);
}

/** A user account of this user, archived or not; system accounts are not found. */
export async function findOwned(db: Db, userId: string, id: string) {
  const row = await db
    .selectFrom('accounts')
    .select(['id', 'archived', 'currency', 'kind'])
    .where('user_id', '=', userId)
    .where('id', '=', id)
    .where('system_role', 'is', null)
    .executeTakeFirst();
  if (row === undefined) throw notFound();
  return row;
}

function archivedProblem(): RequestProblem {
  return new RequestProblem(
    409,
    'account_archived',
    'This account is archived.',
  );
}

export type UpdateAccount = Readonly<{
  name?: string | undefined;
  budgetGroup?: BudgetGroup | undefined;
  colour?: AccountView['colour'] | undefined;
  icon?: AccountView['icon'] | undefined;
  /** Null clears it. */
  creditLimit?: Money | null | undefined;
  /** Null clears it. */
  dueDay?: number | null | undefined;
  /** Null clears it. */
  minPayment?: Money | null | undefined;
  /** Null clears it. */
  subtype?: string | null | undefined;
}>;

export async function updateAccount(
  db: Kysely<DB>,
  userId: string,
  id: string,
  input: UpdateAccount,
  now: Date,
): Promise<AccountView> {
  await db.transaction().execute(async (trx) => {
    const row = await findOwned(trx, userId, id);
    checkCredit(row.kind, row.currency, {
      limit: input.creditLimit,
      dueDay: input.dueDay,
      minPayment: input.minPayment,
    });
    const fields = {
      ...(input.name === undefined ? {} : { name: input.name }),
      ...(input.colour === undefined ? {} : { colour: input.colour }),
      ...(input.icon === undefined ? {} : { icon: input.icon }),
      ...(input.creditLimit === undefined
        ? {}
        : { credit_limit_minor: input.creditLimit?.amountMinor ?? null }),
      ...(input.dueDay === undefined ? {} : { due_day: input.dueDay }),
      ...(input.minPayment === undefined
        ? {}
        : { min_payment_minor: input.minPayment?.amountMinor ?? null }),
      ...(input.subtype === undefined ? {} : { subtype: input.subtype }),
    };
    if (Object.keys(fields).length > 0) {
      await uniquely(
        () =>
          trx
            .updateTable('accounts')
            .set({ ...fields, updated_at: now.toISOString() })
            .where('user_id', '=', userId)
            .where('id', '=', id)
            .execute(),
        nameTaken,
      );
    }
    if (input.budgetGroup === undefined) return;
    if (row.archived === 1) throw archivedProblem();
    const { chart, ledger, today, pools } = await state(trx, userId, now);
    const current = groupsOn(pools, today).get(accountId(id));
    if (current === input.budgetGroup) return;
    // Effective today, as a dated system transaction (docs/domain.md
    // "Edge cases"); it moves the account into the default Budget or
    // Savings pool.
    const entry = budgetSwitch(
      chart,
      ledger,
      newEntry(now, today),
      { accountId: accountId(id), budgetGroup: input.budgetGroup },
      current ?? null,
    );
    await appendTransaction(trx, userId, entry, { source: 'system' });
  });
  return getAccount(db, userId, id, now);
}

export type Settle =
  | Readonly<{ method: 'transfer'; toAccountId: string }>
  | Readonly<{ method: 'write_off' }>;

// The entry that brings an account's balance to zero.
function settlement(
  chart: Chart,
  from: AccountId,
  balance: Money,
  settle: Settle,
  entry: ReturnType<typeof newEntry>,
): Transaction {
  if (settle.method === 'write_off') {
    return writeOff(chart, entry, { accountId: from, balance });
  }
  const to = accountId(settle.toAccountId);
  const target = chart.get(to);
  if (target === undefined || target.systemRole !== null) throw notFound();
  if (target.archived) throw archivedProblem();
  if (target.currency !== balance.currency) {
    throw new RequestProblem(
      400,
      'currency_mismatch',
      `Transfer the balance to an account in ${balance.currency}.`,
    );
  }
  const positive = balance.amountMinor > 0;
  return transfer(chart, entry, {
    fromId: positive ? from : to,
    toId: positive ? to : from,
    sent: money(Math.abs(balance.amountMinor), balance.currency),
  });
}

/**
 * Archives an account at zero balance (FR-L8). A remaining balance is
 * refused unless `settle` moves it to another account or writes it off in
 * the same database transaction.
 */
export async function archiveAccount(
  db: Kysely<DB>,
  userId: string,
  id: string,
  settle: Settle | undefined,
  now: Date,
): Promise<AccountView> {
  await db.transaction().execute(async (trx) => {
    const row = await findOwned(trx, userId, id);
    if (row.archived === 1) return;
    const { chart, ledger, today } = await state(trx, userId, now);
    const balance = balanceOf(chart, ledger, accountId(id));
    if (balance.amountMinor !== 0) {
      if (settle === undefined) {
        const { locale } = await trx
          .selectFrom('users')
          .select('locale')
          .where('id', '=', userId)
          .executeTakeFirstOrThrow();
        throw new RequestProblem(
          409,
          'account_not_empty',
          `The account still holds ${formatMoney(balance, locale)}. Transfer it to another account in ${balance.currency} or write it off, then archive the account.`,
        );
      }
      const withSystem = await ensureSystemAccounts(
        trx,
        userId,
        chart,
        [balance.currency],
        now,
      );
      const entry = settlement(
        withSystem,
        accountId(id),
        balance,
        settle,
        newEntry(now, today),
      );
      await appendTransaction(trx, userId, entry, { source: 'api' });
    }
    await trx
      .updateTable('accounts')
      .set({ archived: 1, updated_at: now.toISOString() })
      .where('user_id', '=', userId)
      .where('id', '=', id)
      .execute();
  });
  return getAccount(db, userId, id, now);
}

/**
 * What each way of clearing the balance would do to today's figure, worked
 * out by core's daily projection on the ledger plus the entry that
 * archiving would record (FR-L8). Nothing is written.
 */
export async function archiveImpact(
  db: Kysely<DB>,
  userId: string,
  id: string,
  now: Date,
): Promise<ArchiveImpactView> {
  const { view, timeZone } = await db.transaction().execute(async (trx) => {
    await findOwned(trx, userId, id);
    return loadView(trx, userId);
  });
  const today = localDateIn(now, timeZone);
  const from = accountId(id);
  const balance = balanceOf(view.chart, view.ledger, from);
  const chart = withSystemAccounts(view.chart, [balance.currency], now);
  const withSystem = { ...view, chart };
  const leftToday = dailyFiguresOn(withSystem, today).leftToday;
  const change = (settle: Settle) => {
    if (balance.amountMinor === 0)
      return {
        leftTodayDrop: money(0, view.settings.defaultCurrency),
        leftTodayAfter: leftToday,
      };
    const { drop, after } = leftTodayChange(
      withSystem,
      today,
      settlement(chart, from, balance, settle, newEntry(now, today)),
    );
    return { leftTodayDrop: drop, leftTodayAfter: after };
  };
  const targets = [...view.chart.values()].filter(
    (a) =>
      a.systemRole === null &&
      !a.archived &&
      a.id !== from &&
      a.currency === balance.currency,
  );
  return {
    leftToday,
    writeOff: change({ method: 'write_off' }),
    transfers: targets.map((target) => ({
      toAccountId: target.id,
      ...change({ method: 'transfer', toAccountId: target.id }),
    })),
  };
}

/**
 * An account's end-of-day balance for the last `days` days, today
 * included, in its own currency. Archived accounts have a history too.
 */
export async function accountHistory(
  db: Kysely<DB>,
  userId: string,
  id: string,
  days: number,
  now: Date,
): Promise<AccountHistoryView> {
  const { view, timeZone } = await db.transaction().execute(async (trx) => {
    await findOwned(trx, userId, id);
    return loadView(trx, userId);
  });
  const today = localDateIn(now, timeZone);
  return {
    points: balanceHistory(
      view,
      accountId(id),
      addDays(today, 1 - days),
      today,
    ),
  };
}
