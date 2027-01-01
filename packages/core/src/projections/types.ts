import type {
  CurrencyCode,
  LocalDate,
  Money,
  IncomeClass,
  PaydayRule,
  Rate,
  BillSchedule,
} from '@allotr/shared';
import type { Chart } from '../ledger/chart.ts';
import type {
  CategoryId,
  Transaction,
  TransactionId,
} from '../ledger/types.ts';
import type { IouSetup } from './ious.ts';
import type { Policies } from './policies.ts';
import type { BudgetPeriodRule, BudgetSetup, DailyMode } from './budgets.ts';
import type { PayYourselfFirst } from './plan.ts';
import type { PoolSetup } from './pools.ts';
import type { RefundLink } from './refunds.ts';
import type { WithdrawalLink } from './withdrawal-links.ts';

// Inputs and results of the projections: cycles and the daily figures
// (docs/domain.md "Daily usable" and "Cycles"). Everything is computed from
// these inputs; nothing is stored (invariant 8).

declare const brand: unique symbol;
export type BillId = string & { readonly [brand]: 'BillId' };
export const billId = (id: string) => id as BillId;

export type BillPayment = Readonly<{
  /** The due date this payment settles. */
  dueOn: LocalDate;
  paidOn: LocalDate;
  /** The entry that paid it, when linked; pace leaves it out. */
  transactionId?: TransactionId | null;
  /**
   * What the linked entry took from the bill's account, in the bill's
   * currency; null when nothing is linked or it was undone. For a part it
   * is that part.
   */
  paid?: Money | null;
  /**
   * How much of the entry went to this due date, when that was stated: a
   * part, or one line of an entry that paid several. Left out (or null) for
   * a mark that settles the due date with the whole entry.
   */
  part?: Money | null;
  /**
   * The amount the parts have to reach, noted once they did. Left out until
   * then.
   */
  due?: Money | null;
}>;

/** A due date that will not be paid; it is no longer reserved or due. */
export type BillSkip = Readonly<{
  dueOn: LocalDate;
  /** The day it was skipped: it is still reserved on the days before. */
  skippedOn: LocalDate;
}>;

/** A bill reserved at payday until it is paid or skipped. */
export type Bill = Readonly<{
  id: BillId;
  amount: Money;
  /** Day of the month; shorter months use their last day. */
  dueDay: number;
  /** Its due dates when they are not every month on `dueDay`. */
  schedule?: BillSchedule | null | undefined;
  payments: readonly BillPayment[];
  /** The due dates the user said will not be paid. */
  skips?: readonly BillSkip[];
  /**
   * Unpaid due dates from this day on stay reserved after their cycle
   * ends. Without it, a bill reserves only the current cycle's due dates.
   */
  carryFrom?: LocalDate | null;
  /**
   * The amount changes from payment to payment, such as a price in another
   * currency: each due date reserves what the latest earlier payment took,
   * and `amount` until one has.
   */
  variable?: boolean;
}>;

/** How many units of `quote` one unit of `base` buys from `asOf`. */
export type ExchangeRate = Readonly<{
  base: CurrencyCode;
  quote: CurrencyCode;
  rate: Rate;
  asOf: LocalDate;
}>;

export type LedgerSettings = Readonly<{
  defaultCurrency: CurrencyCode;
  /** The day the user started: the first cycle opens then, from opening balances. */
  startedOn: LocalDate;
  /** How the next payday is predicted (docs/domain.md "Policies"). */
  paydayRule: PaydayRule;
  /** Day of the month that payday falls on (FR-C2). */
  paydayDay: number;
  /** The next payday, when it differs from the predicted one. */
  paydayOverride: LocalDate | null;
  /**
   * A savings pool may count toward the daily number only when this is on
   * (ADR 0021). Off when omitted: savings are never included.
   */
  countSavingsInDaily?: boolean;
  /** Budgets follow the cycle (default) or calendar months. */
  budgetPeriod?: BudgetPeriodRule;
  /** What the daily number divides; free money when omitted. */
  dailyMode?: DailyMode;
  /** Savings set aside first at payday; none when omitted. */
  payYourselfFirst?: PayYourselfFirst | null;
  /** Months of expenses the emergency fund aims at (3 when omitted). */
  emergencyMonths?: number;
  /**
   * Outside-funded expenses count against budgets (docs/domain.md
   * "Funding"). Off when omitted: they do not.
   */
  outsideConsumesBudgets?: boolean;
}>;

/** Everything the projections read. */
export type LedgerView = Readonly<{
  chart: Chart;
  ledger: readonly Transaction[];
  /** Income categories whose entries are paychecks. */
  paycheckCategories: ReadonlySet<CategoryId>;
  /**
   * The income categories that are not earned income (`passive` counts as
   * earnings, `gift` and `refund` do not). A category not listed is earned.
   * None when omitted.
   */
  incomeClasses?: ReadonlyMap<CategoryId, IncomeClass>;
  settings: LedgerSettings;
  bills: readonly Bill[];
  rates: readonly ExchangeRate[];
  /**
   * The user's pools and account moves. When omitted, the two default pools
   * (Budget, Savings) follow each account's budget group and its switches.
   */
  pools?: PoolSetup;
  /** The user's budgets (ADR 0021). None when omitted. */
  budgets?: BudgetSetup;
  /** Who owes whom (ADR 0024). None when omitted. */
  ious?: IouSetup;
  /**
   * Balance adjustments (ADR 0043): entries posted by reconciling to make
   * up a difference. They move balances but are never spending or income.
   * None when omitted.
   */
  reconcileAdjustments?: ReadonlySet<TransactionId>;
  /**
   * Expense entries paid with money that was never the user's to budget.
   * Pace, the calendar and cycle reports leave their spending out and show
   * it apart; balances and the daily number do not read it. None when
   * omitted.
   */
  outsideFunded?: ReadonlySet<TransactionId>;
  /**
   * Savings withdrawals tied to the purchases they paid for (ADR 0038).
   * The budget reads them through `budgetView`; balances do not. None when
   * omitted.
   */
  withdrawalLinks?: readonly WithdrawalLink[];
  /**
   * Which purchase each refund entry refunds (ADR 0045). The budget reads
   * them; totals need only the refund's own postings. None when omitted.
   */
  refundLinks?: readonly RefundLink[];
  /** Defaults to the default strategies (docs/domain.md "Policies"). */
  policies?: Partial<Policies>;
}>;

/** What `compareEntries` reads: an entry's place in the ledger's order. */
export type EntryKey = Pick<
  Transaction,
  'id' | 'occurredOn' | 'sortRank' | 'createdAt'
>;

/**
 * One period from a paycheck to the next. The first cycle opens when the
 * user started, or with an earlier paycheck from imported history.
 */
export type Cycle = Readonly<{
  openedOn: LocalDate;
  /** The paycheck that opened it; null for the first cycle. */
  openedBy: TransactionId | null;
  /**
   * Where the opening paycheck sits in its day (ADR 0039): entries ordered
   * before it belong to the cycle it closed. Null for the first cycle.
   */
  cut: EntryKey | null;
  /** The payday it runs to: the override or the predicted day. */
  payday: LocalDate;
  /** The day the next cycle opened; null for the open cycle. */
  closedOn: LocalDate | null;
}>;

/** A projected figure, and the currencies left out for lack of a rate. */
export type Figure = Readonly<{
  amount: Money;
  missingRates: readonly CurrencyCode[];
}>;

/** An unpaid bill due date, on or before the day asked about. */
export type BillDue = Readonly<{
  billId: BillId;
  dueOn: LocalDate;
  /** What is still to pay. */
  amount: Money;
  /** What parts have paid toward it already; left out when nothing has. */
  partPaid?: Money;
}>;

/** A bill's due date in the current cycle, and when it was marked paid. */
export type CycleBill = Readonly<{
  billId: BillId;
  dueOn: LocalDate;
  /** What it took once paid; what is still to pay while it is open. */
  amount: Money;
  /** The day of the payment that settled it. */
  paidOn: LocalDate | null;
  /** What parts have paid toward an open one; left out when nothing has. */
  partPaid?: Money;
  /** The day the user skipped it; a skipped due date is not reserved. */
  skippedOn: LocalDate | null;
}>;

export type DailyFigures = Readonly<{
  today: LocalDate;
  cycle: Cycle;
  /** The payday, or tomorrow while payday is overdue. */
  cycleEnd: LocalDate;
  /** Payday has passed without a paycheck; the cycle runs day by day. */
  overdue: boolean;
  daysLeft: number;
  /** On-budget money minus unpaid reserved bills, now. */
  available: Money;
  /** On-budget balances now. */
  onBudget: Money;
  /** Unpaid reserved bills now: always `onBudget − available`. */
  reserved: Money;
  /** `available` before today's spending: what today's allowance splits. */
  startOfDay: Money;
  /** Spending that counts against today; what is spread is not in it. */
  spentToday: Money;
  /** Today's spending that is spread over the days left (ADR 0054). */
  spreadToday: Money;
  /** Today's payments linked to a bill, which `spentToday` leaves out. */
  billsPaidToday: Money;
  todayAllowance: Money;
  leftToday: Money;
  liveDaily: Money;
  /** Spending since the cycle opened, today included; adjustments left out. */
  cycleSpent: Money;
  /**
   * `cycleSpent` without the entries pace leaves out: payments linked to a
   * bill, outside-funded expenses, and their undos. Nor is spread spending
   * in it, which the daily number already carries.
   */
  paceSpent: Money;
  /** The cycle's spending that was spread; `cycleSpent` counts it too. */
  cycleSpread: Money;
  /** Bills in the cycle due by today and not yet paid. */
  billsDue: readonly BillDue[];
  /** Every due date the cycle reserves, paid or not, earliest first. */
  cycleBills: readonly CycleBill[];
  /** Set-aside budgets' holds: money kept out of the daily number. Zero without budgets. */
  held: Money;
  /** `available` less `held`: what the daily number divides by default. */
  free: Money;
  /** What the daily number divides (docs/domain.md "Daily usable"). */
  dailyMode: DailyMode;
  /** The figure `liveDaily` splits over the days left, by `dailyMode`. */
  dailyBase: Money;
  /**
   * The part of `spentToday` that counted against the daily number: not
   * what was paid out of a set-aside budget's hold. Equals `spentToday`
   * without budgets.
   */
  dailySpentToday: Money;
  /** Currencies without a rate to the default one, left out of the figures. */
  missingRates: readonly CurrencyCode[];
}>;
