import {
  compareEntries,
  type Payees,
  validLinks,
  type ExchangeRate,
  type Transaction,
  payeeId,
  type WithdrawalLink,
} from '@allotr/core';
import {
  billScheduleSchema,
  type BillSchedule,
  localDate,
  localDateIn,
  money,
  type CategoryView,
  type IncomeClass,
  type LedgerSettingsView,
  type LocalDate,
  type Money,
} from '@allotr/shared';
import { unlinkedByUndo } from './bill-links.ts';
import { storedSchedule } from './bill-schedule.ts';
import { lapsedByUndo } from './recurring-links.ts';
import { sql } from 'kysely';
import type { BudgetSetup } from '@allotr/core';
import type { Db } from './store.ts';
import { loadBudgetSetup } from './budgets.ts';
import { readLook, type SavedLook } from './appearance-settings.ts';
import { readLedgerSettings } from './ledger-settings.ts';
import { loadChart, loadLedger } from './store.ts';
import { loadRates } from './rates.ts';
import { loadStanding, loadStatementKeys } from './statement-keys.ts';
import { entryPayee, payeeBookOf, payeeRows } from './payees.ts';
import { loadView } from './today.ts';
import { adjustmentOnlyCategories, loadAdjustments } from './adjustments.ts';
import { activeRefundRows } from './refund-rows.ts';

// Everything an export writes, read once in one database transaction so
// the three formats see the same ledger. The formatters are pure functions
// of this snapshot (export-bundle.ts, export-csv.ts, export-beancount.ts).

export type SnapshotAccount = Readonly<{
  id: string;
  name: string;
  kind: 'asset' | 'liability' | 'receivable' | 'payable';
  /** The group at creation; later moves are budget-switch entries. */
  budgetGroup: 'on' | 'off';
  currency: string;
  archived: boolean;
  /** The creation day in the user's time zone. */
  createdOn: LocalDate;
  colour: CategoryView['colour'];
  icon: CategoryView['icon'];
  /** Credit accounts only. */
  creditLimitMinor: number | null;
  dueDay: number | null;
  minPaymentMinor: number | null;
  subtype: string | null;
}>;

export type SystemRole =
  'expenses' | 'income' | 'opening' | 'conversion' | 'receivables' | 'payables';

export type SnapshotIou = Readonly<{
  id: string;
  direction: 'owed-to-me' | 'owed-by-me';
  person: string;
  amount: Money;
  originId: string;
  dueOn: LocalDate | null;
  settlements: readonly Readonly<{
    transactionId: string;
    kind: 'repayment' | 'write-off';
    amount: Money;
  }>[];
}>;

export type SnapshotCategory = Readonly<{
  id: string;
  name: string;
  kind: 'expense' | 'income' | 'transfer';
  parentId: string | null;
  isPaycheck: boolean;
  incomeClass: IncomeClass;
  spread: boolean | null;
  colour: CategoryView['colour'];
  icon: CategoryView['icon'];
  mergedIntoId: string | null;
}>;

export type SnapshotBill = Readonly<{
  name: string;
  accountId: string;
  amount: Money;
  price: Money | null;
  categoryId: string | null;
  dueDay: number;
  /** Null when every month on `dueDay`. */
  schedule: BillSchedule | null;
  active: boolean;
  payments: readonly Readonly<{
    dueOn: LocalDate;
    paidOn: LocalDate;
    transactionId: string | null;
    recorded: boolean;
    /** The stated share of the entry; null for a whole mark. */
    amount: Money | null;
    /** What the parts had to reach, once they did. */
    due: Money | null;
  }>[];
  skips: readonly Readonly<{ dueOn: LocalDate; skippedOn: LocalDate }>[];
  carryFrom: LocalDate | null;
}>;

export type SnapshotReconciliation = Readonly<{
  accountId: string;
  on: LocalDate;
  stated: Money;
  computed: Money;
  adjustmentId: string | null;
  /** The adjustment was given a category since (ADR 0043). */
  explained: boolean;
}>;

export type SnapshotPool = Readonly<{
  id: string;
  name: string;
  kind: 'spending' | 'savings';
  countsTowardDaily: boolean;
  defaultFor: 'on' | 'off' | null;
  archived: boolean;
  colour: CategoryView['colour'];
  icon: CategoryView['icon'];
}>;

export type SnapshotPoolMove = Readonly<{
  accountId: string;
  poolId: string;
  on: LocalDate;
}>;

export type SnapshotGoal = Readonly<{
  name: string;
  accountId: string | null;
  poolId: string | null;
  target: Money;
  targetOn: LocalDate | null;
  archived: boolean;
}>;

export type SnapshotPayee = Readonly<{
  name: string;
  expenseCategoryId: string | null;
  incomeCategoryId: string | null;
  archived: boolean;
}>;

/** A refund by the shape of its postings, as core's `isRefund` says. */
export function isRefundEntry(
  entry: Transaction,
  systemRoles: ReadonlyMap<string, SystemRole>,
): boolean {
  const legs = entry.postings.filter(
    (p) => systemRoles.get(p.accountId) === 'expenses',
  );
  return (
    entry.kind === 'expense' &&
    legs.length > 0 &&
    legs.every((p) => p.amount.amountMinor < 0)
  );
}

export type SnapshotRefundLink = Readonly<{
  purchaseId: string;
  /** Of an income linked as a refund: what it was. */
  incomeCategoryId: string | null;
  incomePayee: string | null;
}>;

/** A repeating income or transfer with what became of its due dates. */
export type SnapshotRecurring = Readonly<{
  kind: 'income' | 'transfer';
  mode: 'remind' | 'auto' | 'off';
  accountId: string;
  toAccountId: string | null;
  amount: Money;
  received: Money | null;
  categoryId: string | null;
  note: string | null;
  payee: string | null;
  tags: readonly string[];
  schedule: BillSchedule;
  since: LocalDate;
  autoFrom: LocalDate;
  dates: readonly Readonly<{
    dueOn: LocalDate;
    outcome: 'logged' | 'skipped' | 'open';
    transactionId: string | null;
    auto: boolean;
  }>[];
}>;

export type Snapshot = Readonly<{
  /** Payees that are not merged away, by name. */
  payees: readonly SnapshotPayee[];
  /** The payee's name now, by entry id. */
  entryPayees: ReadonlyMap<string, string>;
  settings: LedgerSettingsView;
  /** The themes the user chose and made. */
  look: SavedLook;
  /** Oldest first, archived ones too. */
  goals: readonly SnapshotGoal[];
  /** User accounts, oldest first. */
  accounts: readonly SnapshotAccount[];
  /** System accounts by id. */
  systemRoles: ReadonlyMap<string, SystemRole>;
  /** Balance adjustments, their earlier versions and undos (ADR 0043). */
  adjustments: ReadonlySet<string>;
  /** Categories only adjustments use; the bundle leaves them out. */
  adjustmentCategories: ReadonlySet<string>;
  /** Every category, merged ones too, parents before children. */
  categories: readonly SnapshotCategory[];
  /** Every entry, undos too, by date, then time of entry, then id. */
  entries: readonly Transaction[];
  /** Expenses paid with outside money (`funding`); absent entries are own. */
  outsideFunded: ReadonlySet<string>;
  /**
   * The withdrawal links that count (ADR 0038), by link id. Links that do
   * not fit their entries are left out: an import would refuse them.
   */
  withdrawalLinks: readonly WithdrawalLink[];
  /** The purchase each refund entry refunds (ADR 0045), by refund id. */
  refundLinks: ReadonlyMap<string, SnapshotRefundLink>;
  /** Tag names by entry id. */
  tags: ReadonlyMap<string, readonly string[]>;
  rates: readonly ExchangeRate[];
  bills: readonly SnapshotBill[];
  recurring: readonly SnapshotRecurring[];
  reconciliations: readonly SnapshotReconciliation[];
  /** Imported statement rows, by the entry that stands (ADR 0049). */
  statementKeys: readonly Readonly<{
    accountId: string;
    kind: 'bank' | 'print';
    key: string;
    /** Null once the entry was deleted. */
    transactionId: string | null;
    rowDate: LocalDate;
  }>[];
  ious: readonly SnapshotIou[];
  /** In their order, archived ones too. */
  pools: readonly SnapshotPool[];
  /** Moves between pools, in the order they took effect. */
  poolMoves: readonly SnapshotPoolMove[];
  /** Budgets, cover order and per-entry cover as core reads them. */
  budgetSetup: BudgetSetup;
  /** Tag names by tag id, used or not. */
  tagNames: ReadonlyMap<string, string>;
}>;

async function snapshotStatementKeys(
  db: Db,
  userId: string,
): Promise<Snapshot['statementKeys']> {
  const keys = await loadStatementKeys(db, userId);
  if (keys.length === 0) return [];
  const standing = await loadStanding(db, userId);
  return keys.map(({ accountId, kind, key, rowDate, transactionId: id }) => {
    const at = id === null ? null : standing(id);
    return {
      accountId,
      kind,
      key,
      rowDate,
      transactionId: at === null || at.undone ? null : at.id,
    };
  });
}

async function snapshotRecurring(
  db: Db,
  userId: string,
  book: Payees,
): Promise<SnapshotRecurring[]> {
  const rows = await db
    .selectFrom('recurring')
    .selectAll()
    .where('user_id', '=', userId)
    .orderBy('created_at')
    .orderBy('id')
    .execute();
  if (rows.length === 0) return [];
  const tags = await db
    .selectFrom('recurring_tags')
    .innerJoin('tags', 'tags.id', 'recurring_tags.tag_id')
    .select(['recurring_tags.recurring_id', 'tags.name'])
    .where('recurring_tags.user_id', '=', userId)
    .orderBy('tags.name')
    .execute();
  const dates = await db
    .selectFrom('recurring_dates')
    .select([
      'recurring_id',
      'due_on',
      'outcome',
      'transaction_id',
      'auto',
      // A logged date whose entry was undone or replaced waits again.
      lapsedByUndo.as('lapsed'),
    ])
    .where('user_id', '=', userId)
    .orderBy('due_on')
    .execute();
  return rows.map((row): SnapshotRecurring => ({
    kind: row.kind as SnapshotRecurring['kind'],
    mode: row.mode as SnapshotRecurring['mode'],
    accountId: row.account_id,
    toAccountId: row.to_account_id,
    amount: money(row.amount_minor, row.currency),
    received:
      row.received_minor === null || row.received_currency === null
        ? null
        : money(row.received_minor, row.received_currency),
    categoryId: row.category_id,
    note: row.note,
    payee: entryPayee(book, row.payee_id)?.name ?? null,
    tags: tags.filter((t) => t.recurring_id === row.id).map((t) => t.name),
    schedule: billScheduleSchema.parse(JSON.parse(row.schedule)),
    since: localDate(row.since),
    autoFrom: localDate(row.auto_from),
    dates: dates
      .filter((d) => d.recurring_id === row.id)
      .map((d) => {
        const lapsed = d.outcome === 'logged' && d.lapsed;
        return {
          dueOn: localDate(d.due_on),
          outcome: lapsed
            ? 'open'
            : (d.outcome as 'logged' | 'skipped' | 'open'),
          transactionId: lapsed ? null : d.transaction_id,
          auto: d.auto === 1,
        };
      }),
  }));
}

export async function loadSnapshot(db: Db, userId: string): Promise<Snapshot> {
  const settings = await readLedgerSettings(db, userId);
  const look = await readLook(db, userId);
  const payeeList = await payeeRows(db, userId);
  const book = payeeBookOf(payeeList);
  const goalRows = await db
    .selectFrom('goals')
    .select([
      'name',
      'account_id',
      'pool_id',
      'target_minor',
      'currency',
      'target_on',
      'archived',
    ])
    .where('user_id', '=', userId)
    .orderBy('created_at')
    .orderBy('id')
    .execute();
  const recurring = await snapshotRecurring(db, userId, book);
  const chart = await loadChart(db, userId);
  const [
    accountRows,
    categoryRows,
    ledger,
    tagRows,
    rates,
    billRows,
    paymentRows,
    skipRows,
    reconciliationRows,
    iouRows,
    settlementRows,
    poolRows,
    moveRows,
    budgetSetup,
    tagNameRows,
    outsideRows,
  ] = await Promise.all([
    db
      .selectFrom('accounts')
      .select([
        'id',
        'name',
        'kind',
        'system_role',
        'budget_group',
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
      .orderBy('created_at')
      // As the accounts are listed, so a restore keeps their order.
      .orderBy(sql`rowid`)
      .execute(),
    db
      .selectFrom('categories')
      .select([
        'id',
        'name',
        'kind',
        'parent_id',
        'is_paycheck',
        'income_class',
        'spread',
        'colour',
        'icon',
        'merged_into_id',
        'position',
      ])
      .where('user_id', '=', userId)
      .orderBy('kind')
      .orderBy('position')
      .orderBy(sql`lower(name)`)
      .orderBy('id')
      .execute(),
    loadLedger(db, userId, chart),
    db
      .selectFrom('transaction_tags')
      .innerJoin('tags', 'tags.id', 'transaction_tags.tag_id')
      .select(['transaction_tags.transaction_id', 'tags.name'])
      .where('transaction_tags.user_id', '=', userId)
      .orderBy('tags.name')
      .execute(),
    loadRates(db, userId),
    db
      .selectFrom('bills')
      .select([
        'id',
        'name',
        'account_id',
        'amount_minor',
        'currency',
        'price_minor',
        'price_currency',
        'category_id',
        'due_day',
        'schedule',
        'active',
        'carry_from',
      ])
      .where('user_id', '=', userId)
      .orderBy('created_at')
      .orderBy(sql`lower(name)`)
      .orderBy('id')
      .execute(),
    db
      .selectFrom('bill_payments')
      .select([
        'bill_id',
        'due_on',
        'paid_on',
        'transaction_id',
        'recorded',
        'amount_minor',
        'currency',
        'due_minor',
      ])
      .where('user_id', '=', userId)
      // A mark whose entry was undone or replaced does not count.
      .where((eb) => eb.not(unlinkedByUndo))
      .orderBy('due_on')
      .orderBy('paid_on')
      .orderBy('created_at')
      .orderBy('id')
      .execute(),
    db
      .selectFrom('bill_skips')
      .select(['bill_id', 'due_on', 'skipped_on'])
      .where('user_id', '=', userId)
      .orderBy('due_on')
      .execute(),
    db
      .selectFrom('reconciliations')
      .select([
        'account_id',
        'currency',
        'on_date',
        'stated_minor',
        'computed_minor',
        'adjustment_transaction_id',
        'explained',
      ])
      .where('user_id', '=', userId)
      .orderBy('on_date')
      .orderBy('created_at')
      .execute(),
    db
      .selectFrom('ious')
      .select([
        'id',
        'direction',
        'person',
        'amount_minor',
        'currency',
        'origin_transaction_id',
        'due_on',
      ])
      .where('user_id', '=', userId)
      .orderBy('created_at')
      .orderBy('id')
      .execute(),
    db
      .selectFrom('iou_settlements')
      .select(['iou_id', 'transaction_id', 'kind', 'amount_minor', 'currency'])
      .where('user_id', '=', userId)
      .orderBy('created_at')
      .orderBy('id')
      .execute(),
    db
      .selectFrom('pools')
      .select([
        'id',
        'name',
        'kind',
        'counts_toward_daily',
        'default_for',
        'archived',
        'colour',
        'icon',
      ])
      .where('user_id', '=', userId)
      .orderBy('position')
      .orderBy('id')
      .execute(),
    db
      .selectFrom('pool_moves')
      .select(['account_id', 'pool_id', 'effective_on'])
      .where('user_id', '=', userId)
      .orderBy('effective_on')
      .orderBy('created_at')
      .orderBy('id')
      .execute(),
    loadBudgetSetup(db, userId),
    db
      .selectFrom('tags')
      .select(['id', 'name'])
      .where('user_id', '=', userId)
      .execute(),
    db
      .selectFrom('transactions')
      .select('id')
      .where('user_id', '=', userId)
      .where('funding', '=', 'outside')
      .execute(),
  ]);

  const accounts: SnapshotAccount[] = [];
  const systemRoles = new Map<string, SystemRole>();
  for (const row of accountRows) {
    if (row.system_role !== null) {
      systemRoles.set(row.id, row.system_role as SystemRole);
      continue;
    }
    accounts.push({
      id: row.id,
      name: row.name,
      kind: row.kind as SnapshotAccount['kind'],
      budgetGroup: row.budget_group as 'on' | 'off',
      currency: row.currency,
      archived: row.archived === 1,
      createdOn: localDateIn(new Date(row.created_at), settings.timeZone),
      colour: row.colour as SnapshotAccount['colour'],
      icon: row.icon as SnapshotAccount['icon'],
      creditLimitMinor: row.credit_limit_minor,
      dueDay: row.due_day,
      minPaymentMinor: row.min_payment_minor,
      subtype: row.subtype,
    });
  }

  const categories = categoryRows.map((row): SnapshotCategory => ({
    id: row.id,
    name: row.name,
    kind: row.kind as SnapshotCategory['kind'],
    parentId: row.parent_id,
    isPaycheck: row.is_paycheck === 1,
    incomeClass: row.income_class as IncomeClass,
    spread: row.spread === null ? null : row.spread === 1,
    colour: row.colour as SnapshotCategory['colour'],
    icon: row.icon as SnapshotCategory['icon'],
    mergedIntoId: row.merged_into_id,
  }));
  // Parents in their order, then children in their parents' order; a
  // position counts within one parent.
  const rank = new Map(
    categoryRows
      .filter((row) => row.parent_id === null)
      .map((row, index) => [row.id, index]),
  );
  const order = (c: SnapshotCategory) =>
    c.parentId === null ? -1 : (rank.get(c.parentId) ?? rank.size);
  categories.sort((a, b) => order(a) - order(b));

  // In the user's order within each day, so an import puts them back so.
  const entries = [...ledger].sort(compareEntries);

  const tags = new Map<string, string[]>();
  for (const row of tagRows) {
    tags.set(row.transaction_id, [
      ...(tags.get(row.transaction_id) ?? []),
      row.name,
    ]);
  }

  const bills = billRows.map((row): SnapshotBill => ({
    name: row.name,
    accountId: row.account_id,
    amount: money(row.amount_minor, row.currency),
    price:
      row.price_minor === null || row.price_currency === null
        ? null
        : money(row.price_minor, row.price_currency),
    categoryId: row.category_id,
    dueDay: row.due_day,
    schedule: storedSchedule(row.schedule),
    active: row.active === 1,
    payments: paymentRows
      .filter((p) => p.bill_id === row.id)
      .map((p) => ({
        dueOn: p.due_on as LocalDate,
        paidOn: p.paid_on as LocalDate,
        transactionId: p.transaction_id,
        recorded: p.recorded === 1,
        amount:
          p.amount_minor === null || p.currency === null
            ? null
            : money(p.amount_minor, p.currency),
        due:
          p.due_minor === null || p.currency === null
            ? null
            : money(p.due_minor, p.currency),
      })),
    skips: skipRows
      .filter((s) => s.bill_id === row.id)
      .map((s) => ({
        dueOn: s.due_on as LocalDate,
        skippedOn: s.skipped_on as LocalDate,
      })),
    carryFrom: row.carry_from as LocalDate | null,
  }));

  const reconciliations = reconciliationRows.map(
    (row): SnapshotReconciliation => ({
      accountId: row.account_id,
      on: row.on_date as LocalDate,
      stated: money(row.stated_minor, row.currency),
      computed: money(row.computed_minor, row.currency),
      adjustmentId: row.adjustment_transaction_id,
      explained: row.explained === 1,
    }),
  );

  const ious = iouRows.map((row): SnapshotIou => ({
    id: row.id,
    direction: row.direction === 'owed-by-me' ? 'owed-by-me' : 'owed-to-me',
    person: row.person,
    amount: money(row.amount_minor, row.currency),
    originId: row.origin_transaction_id,
    dueOn: row.due_on === null ? null : (row.due_on as LocalDate),
    settlements: settlementRows
      .filter((s) => s.iou_id === row.id)
      .map((s) => ({
        transactionId: s.transaction_id,
        kind:
          s.kind === 'write-off'
            ? ('write-off' as const)
            : ('repayment' as const),
        amount: money(s.amount_minor, s.currency),
      })),
  }));

  const exported = new Set<string>(entries.map((entry) => entry.id));

  return {
    payees: payeeList
      .filter((row) => row.merged_into_id === null)
      .map((row) => ({
        name: row.name,
        expenseCategoryId: row.expense_category_id,
        incomeCategoryId: row.income_category_id,
        archived: row.archived === 1,
      })),
    entryPayees: new Map(
      entries.flatMap((entry): [string, string][] => {
        const payee = entryPayee(book, entry.payeeId);
        return payee === null ? [] : [[entry.id, payee.name]];
      }),
    ),
    settings,
    look,
    goals: goalRows.map((row) => ({
      name: row.name,
      accountId: row.account_id,
      poolId: row.pool_id,
      target: money(row.target_minor, row.currency),
      targetOn: row.target_on === null ? null : localDate(row.target_on),
      archived: row.archived === 1,
    })),
    accounts,
    systemRoles,
    categories,
    entries,
    outsideFunded: new Set(outsideRows.map((row) => row.id)),
    adjustments: await loadAdjustments(db, userId),
    adjustmentCategories: await adjustmentOnlyCategories(db, userId),
    withdrawalLinks: validLinks((await loadView(db, userId)).view),
    refundLinks: new Map(
      (await activeRefundRows(db, userId))
        .filter(
          (row) => exported.has(row.refundId) || exported.has(row.purchaseId),
        )
        .map((row): [string, SnapshotRefundLink] => [
          row.refundId,
          {
            purchaseId: row.purchaseId,
            incomeCategoryId: row.incomeCategoryId,
            incomePayee:
              entryPayee(
                book,
                row.incomePayeeId === null ? null : payeeId(row.incomePayeeId),
              )?.name ?? null,
          },
        ]),
    ),
    tags,
    rates,
    bills,
    recurring,
    reconciliations,
    statementKeys: await snapshotStatementKeys(db, userId),
    ious,
    pools: poolRows.map((row): SnapshotPool => ({
      id: row.id,
      name: row.name,
      kind: row.kind === 'savings' ? 'savings' : 'spending',
      countsTowardDaily: row.counts_toward_daily === 1,
      defaultFor:
        row.default_for === 'on' || row.default_for === 'off'
          ? row.default_for
          : null,
      archived: row.archived === 1,
      colour: row.colour as SnapshotPool['colour'],
      icon: row.icon as SnapshotPool['icon'],
    })),
    poolMoves: moveRows.map((row) => ({
      accountId: row.account_id,
      poolId: row.pool_id,
      on: row.effective_on as LocalDate,
    })),
    budgetSetup,
    tagNames: new Map(tagNameRows.map((row) => [row.id, row.name])),
  };
}
