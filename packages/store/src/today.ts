import {
  categoryId,
  cycleAllocation,
  dailyFigures,
  dailyFiguresOn,
  paceDiff,
  reservedParts,
  transactionId,
  type CategoryId,
  type LedgerView,
  type TransactionId,
} from '@allotr/core';
import {
  addDays,
  localDateIn,
  money,
  type IncomeClass,
  type Money,
  type TodayView,
} from '@allotr/shared';
import { sql, type Kysely } from 'kysely';
import type { DB } from './schema.ts';
import { loadBills } from './bills.ts';
import { readLedgerSettings, readLedgerStart } from './ledger-settings.ts';
import { cachedLoad } from './ledger-cache.ts';
import { loadRates } from './rates.ts';
import { loadBudgetSetup } from './budgets.ts';
import { loadIouSetup } from './iou-setup.ts';
import { loadWithdrawalLinks } from './withdrawal-link-rows.ts';
import { loadChart, loadLedger, loadPoolSetup, type Db } from './store.ts';

// Today's figures (FR-C4, FR-C5): everything core's projections read,
// loaded in one read transaction. The load is kept between writes
// (ledger-cache.ts) and the figures are computed fresh for the supplied
// "now" on every request, so a back-dated entry, a new rate or a settings
// change shows at once.

// A category merged into a paycheck category still marks paychecks, so
// merging never reshapes past cycles.
async function paycheckCategories(
  db: Db,
  userId: string,
): Promise<Set<CategoryId>> {
  const rows = await db
    .selectFrom('categories as c')
    .leftJoin('categories as m', (join) =>
      join
        .onRef('m.id', '=', 'c.merged_into_id')
        .onRef('m.user_id', '=', 'c.user_id'),
    )
    .select('c.id')
    .where('c.user_id', '=', userId)
    .where((eb) =>
      eb.or([eb('c.is_paycheck', '=', 1), eb('m.is_paycheck', '=', 1)]),
    )
    .execute();
  return new Set(rows.map((row) => categoryId(row.id)));
}

// The income categories that are not earned income. A category merged into
// another one takes the class of the one it merged into, so merging never
// reshapes past cycles either.
async function incomeClasses(
  db: Db,
  userId: string,
): Promise<Map<CategoryId, IncomeClass>> {
  const rows = await db
    .selectFrom('categories as c')
    .leftJoin('categories as m', (join) =>
      join
        .onRef('m.id', '=', 'c.merged_into_id')
        .onRef('m.user_id', '=', 'c.user_id'),
    )
    .select([
      'c.id',
      sql<string>`coalesce(m.income_class, c.income_class)`.as('income_class'),
    ])
    .where('c.user_id', '=', userId)
    .where('c.kind', '=', 'income')
    .execute();
  return new Map(
    rows.flatMap((row) =>
      row.income_class === 'earned'
        ? []
        : [[categoryId(row.id), row.income_class as IncomeClass] as const],
    ),
  );
}

// The entries reconciling posted to make up a difference, which pace
// leaves out (docs/domain.md "Daily usable"). Found by the reconciliation
// that recorded them, not by category, so renaming or merging the
// Unrecorded categories changes nothing.
async function reconcileAdjustments(
  db: Db,
  userId: string,
): Promise<Set<TransactionId>> {
  const rows = await db
    .selectFrom('reconciliations')
    .select('adjustment_transaction_id as id')
    .where('user_id', '=', userId)
    .where('adjustment_transaction_id', 'is not', null)
    .execute();
  return new Set(
    rows.flatMap((row) => (row.id === null ? [] : [transactionId(row.id)])),
  );
}

// The expenses paid with outside money, which pace, the calendar and cycle
// reports leave out of spending (docs/domain.md "Funding").
async function outsideFunded(
  db: Db,
  userId: string,
): Promise<Set<TransactionId>> {
  const rows = await db
    .selectFrom('transactions')
    .select('id')
    .where('user_id', '=', userId)
    .where('funding', '=', 'outside')
    .execute();
  return new Set(rows.map((row) => transactionId(row.id)));
}

/**
 * Everything core's projections read, and the user's time zone. Nothing in
 * it depends on the date, so it is kept between writes and shared between
 * requests, frozen (ledger-cache.ts).
 */
export function loadView(
  db: Db,
  userId: string,
): Promise<{ view: LedgerView; timeZone: string }> {
  return cachedLoad(db, userId, 'view', null, () => readView(db, userId));
}

async function readView(
  db: Db,
  userId: string,
): Promise<{ view: LedgerView; timeZone: string }> {
  const [
    chart,
    settings,
    user,
    paychecks,
    classes,
    bills,
    rates,
    importedFrom,
    adjustments,
    outside,
    pools,
    budgets,
    withdrawalLinks,
  ] = await Promise.all([
    loadChart(db, userId),
    readLedgerSettings(db, userId),
    db
      .selectFrom('users')
      .select('created_at')
      .where('id', '=', userId)
      .executeTakeFirstOrThrow(),
    paycheckCategories(db, userId),
    incomeClasses(db, userId),
    loadBills(db, userId),
    loadRates(db, userId),
    readLedgerStart(db, userId),
    reconcileAdjustments(db, userId),
    outsideFunded(db, userId),
    loadPoolSetup(db, userId),
    loadBudgetSetup(db, userId),
    loadWithdrawalLinks(db, userId),
  ]);
  const ious = await loadIouSetup(db, userId, settings.iouWriteOffAfterDays);
  const joinedOn = localDateIn(new Date(user.created_at), settings.timeZone);
  const view: LedgerView = {
    chart,
    ledger: await loadLedger(db, userId, chart),
    paycheckCategories: paychecks,
    incomeClasses: classes,
    settings: {
      defaultCurrency: settings.defaultCurrency,
      // The first cycle opens on the day the user joined, or with the
      // imported history (docs/domain.md "Cycles"); imported paychecks
      // before it move the start earlier still.
      startedOn:
        importedFrom !== null && importedFrom < joinedOn
          ? importedFrom
          : joinedOn,
      paydayRule: settings.paydayRule,
      paydayDay: settings.paydayDay,
      paydayOverride: settings.paydayOverride,
      countSavingsInDaily: settings.countSavingsInDaily,
      budgetPeriod: settings.budgetPeriod,
      dailyMode: settings.dailyMode,
      payYourselfFirst: settings.payYourselfFirst,
      emergencyMonths: settings.emergencyMonths,
      outsideConsumesBudgets: settings.outsideConsumesBudgets,
    },
    pools,
    budgets,
    ious,
    bills,
    rates,
    reconcileAdjustments: adjustments,
    outsideFunded: outside,
    withdrawalLinks,
  };
  return { view, timeZone: settings.timeZone };
}

// Names and prices of the bills the figures list.
async function loadBillNames(
  db: Db,
  userId: string,
): Promise<Map<string, { name: string; price: Money | null }>> {
  const rows = await db
    .selectFrom('bills')
    .select(['id', 'name', 'price_minor', 'price_currency'])
    .where('user_id', '=', userId)
    .execute();
  return new Map(
    rows.map((row) => [
      row.id,
      {
        name: row.name,
        price:
          row.price_minor === null || row.price_currency === null
            ? null
            : money(row.price_minor, row.price_currency),
      },
    ]),
  );
}

export async function todayFigures(
  db: Kysely<DB>,
  userId: string,
  now: Date,
): Promise<TodayView> {
  const { view, timeZone, billNames } = await db
    .transaction()
    .execute(async (trx) => ({
      ...(await loadView(trx, userId)),
      billNames: await loadBillNames(trx, userId),
    }));
  const figures = dailyFigures(view, now, timeZone);
  const allocation = cycleAllocation(view, figures.today);
  const reservedSplit = reservedParts(view, figures.today);
  const yesterday = addDays(figures.today, -1);
  const allowanceChange =
    yesterday < view.settings.startedOn
      ? null
      : money(
          figures.todayAllowance.amountMinor -
            dailyFiguresOn(view, yesterday).todayAllowance.amountMinor,
          figures.todayAllowance.currency,
        );
  return {
    today: figures.today,
    cycle: {
      openedOn: figures.cycle.openedOn,
      openedBy: figures.cycle.openedBy,
      payday: figures.cycle.payday,
    },
    cycleEnd: figures.cycleEnd,
    overdue: figures.overdue,
    daysLeft: figures.daysLeft,
    available: figures.available,
    onBudget: figures.onBudget,
    reserved: figures.reserved,
    reservedBills: reservedSplit.bills,
    reservedIous: reservedSplit.ious,
    startOfDay: figures.startOfDay,
    spentToday: figures.spentToday,
    todayAllowance: figures.todayAllowance,
    leftToday: figures.leftToday,
    liveDaily: figures.liveDaily,
    dailyMode: figures.dailyMode,
    held: figures.held,
    dailyBase: figures.dailyBase,
    cycleSpent: figures.cycleSpent,
    paceSpent: figures.paceSpent,
    paceDiff: paceDiff({
      cycle: figures.cycle,
      cycleEnd: figures.cycleEnd,
      today: figures.today,
      paceSpent: figures.paceSpent,
      available: figures.available,
    }),
    allowanceChange,
    allocation: {
      start: allocation.start,
      paycheck: allocation.paycheck,
      carried: allocation.carried,
      paidBills: allocation.paidBills,
      savings: allocation.savings,
      spent: allocation.spent,
      reserved: allocation.reserved,
      free: allocation.free,
      other: allocation.other,
      shareBp: allocation.shareBp,
    },
    billsDue: figures.billsDue.map((due) => ({
      billId: due.billId,
      name: billNames.get(due.billId)?.name ?? '',
      price: billNames.get(due.billId)?.price ?? null,
      dueOn: due.dueOn,
      amount: due.amount,
    })),
    cycleBills: figures.cycleBills.map((bill) => ({
      billId: bill.billId,
      dueOn: bill.dueOn,
      amount: bill.amount,
      paidOn: bill.paidOn,
      skippedOn: bill.skippedOn,
    })),
    missingRates: [
      ...new Set([...figures.missingRates, ...allocation.missingRates]),
    ].sort(),
  };
}
