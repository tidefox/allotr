export const workspaceName = '@allotr/core';

export { LedgerError, type LedgerErrorCode } from './ledger/errors.ts';
export {
  accountId,
  categoryId,
  payeeId,
  transactionId,
  type Account,
  type AccountId,
  type BudgetGroup,
  type BudgetSwitch,
  type CategoryId,
  type PayeeId,
  type EntryMeta,
  type Posting,
  type SystemRole,
  type Transaction,
  type TransactionId,
  type TransactionKind,
  type UserAccountKind,
} from './ledger/types.ts';
export {
  accountIn,
  baseSystemRoles,
  chartOf,
  iouSystemRoles,
  systemAccount,
  systemAccountsNeeded,
  type Chart,
} from './ledger/chart.ts';
export {
  borrow,
  lend,
  repayment,
  writeOffReceivable,
  type BorrowInput,
  type IouDirection,
  type IouWriteOffInput,
  type LendInput,
  type RepaymentInput,
} from './ledger/ious.ts';
export {
  budgetSwitch,
  commit,
  expense,
  income,
  opening,
  refund,
  restore,
  transfer,
  writeOff,
  type PostingDraft,
  type SpendInput,
  type SplitLine,
  type TransactionDraft,
  type TransferInput,
} from './ledger/build.ts';
export {
  compareEntries,
  moveEntry,
  placeEntry,
  sortDay,
  type DaySlot,
} from './ledger/order.ts';
export {
  edit,
  reinstate,
  reverse,
  type ReinstateMeta,
  type ReversalMeta,
} from './ledger/reverse.ts';
export {
  adjustmentKind,
  balanceFromOwed,
  balanceAdjustment,
  reconciliation,
  type Reconciliation,
} from './ledger/reconcile.ts';
export {
  adjustmentEntries,
  adjustmentVersions,
  entryLineage,
  isAdjustmentVersion,
  type AdjustmentHistory,
} from './projections/adjustments.ts';
export {
  accountBalances,
  balanceOf,
  budgetGroupBalances,
  budgetGroupOn,
  budgetGroupsOn,
  type GroupBalances,
} from './ledger/balances.ts';
export {
  billId,
  type Bill,
  type BillDue,
  type CycleBill,
  type BillId,
  type BillPayment,
  type BillSkip,
  type Cycle,
  type DailyFigures,
  type ExchangeRate,
  type Figure,
  type LedgerSettings,
  type LedgerView,
} from './projections/types.ts';
export {
  billDue,
  billLeft,
  billPaid,
  type BillDueState,
} from './projections/bill-dues.ts';
export {
  MATCH_CLOSE_PERCENT,
  MATCH_DAYS_EARLY,
  MATCH_DAYS_LATE,
  dismissalKey,
  matchBillPayments,
  openDueDates,
  payingEntries,
  paymentEvidence,
  type BillMatch,
  type MatchBill,
  type OpenDue,
  type PayingEntry,
} from './projections/bill-matching.ts';
export {
  cycleOn,
  cycleSpan,
  cyclesOf,
  type CycleSpan,
} from './projections/cycles.ts';
export {
  cycleAllocation,
  reservedParts,
  type CycleAllocation,
} from './projections/allocation.ts';
export {
  reconcileDue,
  reconcileEveryDays,
} from './projections/reconcile-due.ts';
export { lastWorkingDayOfMonth, nextPayday } from './projections/payday.ts';
export {
  availableOn,
  budgetFold,
  billsDueOn,
  billsInCycle,
  dailyFigures,
  dailyFiguresOn,
  leftTodayChange,
  leftTodayDrop,
} from './projections/daily.ts';
export {
  emergencyFund,
  netWorthChange,
  netWorthOn,
  netWorthSeries,
  paydayPlan,
  savingsLine,
  weeklyReview,
  type EmergencyFund,
  type NetWorth,
  type NetWorthPoint,
  type PaydayPlan,
  type PayYourselfFirst,
  type PlanLine,
  type WeeklyReview,
} from './projections/plan.ts';
export { dayNetTotals, type DayTotal } from './projections/day-totals.ts';
export {
  compareGroupKeys,
  entryGroupKeys,
  entryGroupTotals,
  entryTotals,
  totalsFromSums,
  type CurrencyTotals,
  type EntryGroupTotals,
  type EntryGrouping,
  type EntryTotals,
} from './projections/entry-totals.ts';
export {
  balanceHistory,
  cycleDays,
  paceToday,
  type CycleDay,
  type CycleDays,
} from './projections/series.ts';
export {
  budgetId,
  budgetPeriodOn,
  coverOrderOf,
  budgetPeriods,
  foldBudgets,
  heldBy,
  leftOf,
  tagId,
  type Budget,
  type BudgetAmount,
  type BudgetFold,
  type BudgetId,
  type BudgetLeftover,
  type BudgetMode,
  type BudgetPeriod,
  type BudgetPeriodLine,
  type BudgetPeriodRule,
  type BudgetReturn,
  type CoverRequest,
  type CoverSource,
  type CoverTake,
  type FoldEnv,
  type Refill,
  type BudgetSetup,
  type BudgetTarget,
  type CategoryNode,
  type DailyMode,
  type SpendLine,
  type TagId,
} from './projections/budgets.ts';
export {
  budgetCovers,
  budgetStatus,
  budgetTotals,
  coverPreview,
  entryBudgetLines,
  type BudgetCover,
  type EntryBudgetLine,
  type BudgetLineStatus,
  type BudgetTotals,
  type CoverUsed,
  type BudgetStatus,
  type CoveredFigures,
  type CoverPreview,
} from './projections/budget-status.ts';
export {
  defaultPoolSetup,
  groupsOn,
  poolCounts,
  poolId,
  poolsOn,
  type Pool,
  type PoolId,
  type PoolKind,
  type PoolMove,
  type PoolInputs,
  type PoolSetup,
} from './projections/pools.ts';
export {
  poolCycleFigures,
  type PoolCycleFigure,
} from './projections/pool-cycle.ts';
export {
  defaultWriteOffAfterDays,
  iouBalanceGaps,
  iouId,
  iouReturns,
  iouStatus,
  iouStatuses,
  iouTotals,
  personOpenOf,
  personOpenTotals,
  type PersonOpen,
  iousOf,
  loanKey,
  type Iou,
  type IouId,
  type IouSettlement,
  type IouSettlementKind,
  type IouSetup,
  type IouStatus,
  type IouTotals,
} from './projections/ious.ts';
export { convertOn, totalOn } from './projections/rates.ts';
export {
  changeSchedule,
  currentRhythm,
  isDueDate,
  monthlyOn,
  nextOpenDue,
  plainMonthlyDay,
  scheduleDates,
  startSchedule,
  type Rhythm,
} from './projections/schedule.ts';
export {
  AUTO_CATCH_UP_DATES,
  autoPostDates,
  matchRecurring,
  matchWindow,
  openRecurringDates,
  recordedDistance,
  recordedEntries,
  type ExpectedDate,
  type RecordedEntry,
  type RecurringKind,
  type RecurringMatch,
} from './projections/recurring.ts';
export {
  billAmount,
  billSchedule,
  carryDeficit,
  defaultPolicies,
  dueDates,
  leftoverStays,
  offerAdjustment,
  reserveAtPayday,
  type BillsStrategy,
  type DateWindow,
  type LeftoverStrategy,
  type OverspendStrategy,
  type Policies,
  type ReconcileAction,
  type ReconcileStrategy,
  type Settlement,
} from './projections/policies.ts';
export {
  amendmentsOf,
  cycleReports,
  type Amendment,
  type CycleReport,
  type GroupTotals,
} from './projections/history.ts';
export {
  categoryGroupsTotal,
  adjustmentsBetween,
  categoryTotalsBetween,
  dailyAverage,
  rollUpCategories,
  type CategoryGroup,
  type SummaryCategoryNode,
} from './projections/category-summary.ts';
export {
  topPayees,
  type CurrencyPayees,
  type Payees,
  type PayeeTotal,
} from './projections/payees.ts';
export {
  findLastUse,
  lastPayeeCategories,
  type PayeeCategories,
  lastUses,
  type LastUse,
  type LastUses,
} from './projections/last-used.ts';
export {
  averageOf,
  changeBp,
  categorySeries,
  cyclePeriods,
  monthPeriods,
  type CategorySeries,
  type SeriesGroup,
  type SeriesPeriod,
} from './projections/category-series.ts';
export {
  calendar,
  heatLevel,
  HEAT_LEVELS,
  MAX_CALENDAR_DAYS,
  type Calendar,
  type CalendarBill,
  type CalendarDay,
  type CalendarIou,
} from './projections/calendar.ts';
export {
  BILL_LEAD_DAYS,
  dueReminders,
  type DueReminder,
  type ReminderKind,
} from './projections/reminders.ts';
export { goalMonthlyNeeded, goalProgressBp } from './projections/goals.ts';
export { creditAvailable, creditNextDue } from './projections/credit.ts';
export { savingsRate } from './projections/savings-rate.ts';
export { incomeClassOf, isEarnings } from './projections/income-class.ts';
export { outsideEntries } from './projections/funding.ts';
export {
  budgetView,
  checkLink,
  linkRoom,
  linkValidity,
  validLinks,
  withdrawalLinkId,
  type DroppedLink,
  type LinkRefusal,
  type LinkValidity,
  type WithdrawalLink,
  type WithdrawalLinkId,
} from './projections/withdrawal-links.ts';
export {
  categoryAmounts,
  fitsRefund,
  isRefund,
  liveRefunds,
  refundable,
  refundAccount,
  shareRefund,
  type Refundable,
  type RefundLine,
  type RefundLink,
  type RefundRefusal,
} from './projections/refunds.ts';
export {
  matchStatement,
  pairByDate,
  rowKeys,
  type AccountEntry,
  type KeyKind,
  type KnownKey,
  type MatchContext,
  type MatchedRow,
  type RowKey,
  type RowMatch,
} from './projections/statement-match.ts';
export { basisPointShares, FULL_SHARE_BP } from './projections/shares.ts';
export { rankTotals, type RankedTotals } from './projections/ranked.ts';
export {
  cycleSnapshot,
  savedBetween,
  type CategoryTotal,
  type CycleSnapshot,
  type Leftover,
} from './projections/snapshot.ts';
export * from './events/index.ts';
