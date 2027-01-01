import { entriesByDay, entriesInOrder } from '../ledger/indexes.ts';
import {
  daysBetween,
  localDateIn,
  money,
  type CurrencyCode,
  type LocalDate,
  type Money,
} from '@allotr/shared';
import type { AccountId, CategoryId, TransactionId } from '../ledger/types.ts';
import { accountBalances } from '../ledger/balances.ts';
import type { Transaction } from '../ledger/types.ts';
import {
  billWindow,
  cycleEndOn,
  cycleOn,
  cycleSpan,
  cyclesOf,
} from './cycles.ts';
import {
  defaultPolicies,
  billDueDates,
  isSettled,
  type Policies,
} from './policies.ts';
import { billDue, billLeft, billPaid } from './bill-dues.ts';
import { adjustmentEntries } from './adjustments.ts';
import { foldBudgets, heldBy, leftOf, type BudgetFold } from './budgets.ts';
import { outsideEntries } from './funding.ts';
import { isRefund, liveRefunds } from './refunds.ts';
import { budgetView } from './withdrawal-links.ts';
import { groupsOn } from './pools.ts';
import { totalOn } from './rates.ts';
import {
  count,
  figureOf,
  merge,
  valuationOf,
  valued,
  type Valued,
} from './valuation.ts';
import type { DailyMode } from './budgets.ts';
import type {
  BillDue,
  Cycle,
  CycleBill,
  DailyFigures,
  Figure,
  LedgerView,
} from './types.ts';

// The daily usable figures (docs/domain.md "Daily usable", FR-C4, FR-C5).
// Balances and reserved bills are summed per currency and each converted
// once, at the rate of the day asked about (ADR 0010); spending is added up
// from what each entry cost on its own day (ADR 0050, valuation.ts).
// Figures for any day come from the same functions, so a back-dated entry
// corrects past and present alike.

export type Sums = Map<CurrencyCode, bigint>;

export function add(sums: Sums, currency: CurrencyCode, amount: bigint): void {
  sums.set(currency, (sums.get(currency) ?? 0n) + amount);
}

export function policiesOf(view: LedgerView): Policies {
  return { ...defaultPolicies, ...view.policies };
}

/**
 * On-budget balances at the end of `date`, per currency. `balances` may be
 * passed in when the caller already has them for that day.
 */
export function onBudgetSums(
  input: LedgerView,
  date: LocalDate,
  balances: ReadonlyMap<AccountId, Money> = accountBalances(
    budgetView(input).ledger,
    date,
  ),
): Sums {
  const view = budgetView(input);
  const groups = groupsOn(view, date);
  const sums: Sums = new Map();
  for (const [id, balance] of balances) {
    if (groups.get(id) === 'on') {
      add(sums, balance.currency, BigInt(balance.amountMinor));
    }
  }
  return sums;
}

/**
 * What the user owes, per currency: the Payables accounts' balances turned
 * positive. Reserved like a bill from the day it is recorded until it is
 * paid (ADR 0024), and read from the ledger so it can never drift from it.
 */
export function owedSums(
  view: LedgerView,
  date: LocalDate,
  balances: ReadonlyMap<AccountId, Money> = accountBalances(view.ledger, date),
): Sums {
  const sums: Sums = new Map();
  for (const [id, balance] of balances) {
    if (view.chart.get(id)?.systemRole === 'payables') {
      add(sums, balance.currency, -BigInt(balance.amountMinor));
    }
  }
  return sums;
}

/**
 * On-budget sums less the bills reserved and unpaid, and less what the user
 * owes, at the end of `date`.
 */
export function lessReserved(
  view: LedgerView,
  cycles: readonly Cycle[],
  date: LocalDate,
  onBudget: Sums,
  owed: Sums = owedSums(view, date),
  /** The cycle whose bills are reserved; the one holding `date` by default. */
  cycle: Cycle = cycleOn(cycles, date),
): Sums {
  const sums: Sums = new Map(onBudget);
  for (const [currency, amount] of owed) add(sums, currency, -amount);
  const reserved = policiesOf(view).bills.reserved(
    view.bills,
    billWindow(cycle, date),
    date,
  );
  for (const [currency, amount] of reserved) add(sums, currency, -amount);
  return sums;
}

/** On-budget balances minus unpaid reserved bills, per currency. */
export function availableSums(
  input: LedgerView,
  cycles: readonly Cycle[],
  date: LocalDate,
): Sums {
  const view = budgetView(input);
  const balances = accountBalances(view.ledger, date);
  return lessReserved(
    view,
    cycles,
    date,
    onBudgetSums(view, date, balances),
    owedSums(view, date, balances),
  );
}

// Adds the undo of every entry in `excluded`. An undo cannot itself be
// undone, so one pass finds them all.
function withUndos(
  view: LedgerView,
  excluded: Set<TransactionId>,
): Set<TransactionId> {
  for (const t of view.ledger) {
    if (t.reversesId !== null && excluded.has(t.reversesId)) {
      excluded.add(t.id);
    }
  }
  return excluded;
}

function linkedPayments(view: LedgerView): Set<TransactionId> {
  const linked = new Set<TransactionId>();
  for (const bill of view.bills) {
    for (const payment of bill.payments) {
      const paidBy = payment.transactionId ?? null;
      if (paidBy !== null) linked.add(paidBy);
    }
  }
  return linked;
}

/** Entries linked to a bill payment, and their undos. */
export function billPaymentEntries(view: LedgerView): Set<TransactionId> {
  return withUndos(view, linkedPayments(view));
}

/**
 * The entries pace leaves out (docs/domain.md "Daily usable"): payments
 * linked to a bill, whose reserve already came out of the budget when
 * the cycle opened, and reconcile adjustments, which make up for past
 * entries rather than record new spending, and outside-funded expenses
 * (docs/domain.md "Funding"). Their undos go with them, so undoing one
 * never moves pace.
 */
export function paceExclusions(
  view: LedgerView,
  /** Leaves outside-funded expenses in, as budgets can be set to. */
  keepOutside = false,
): Set<TransactionId> {
  const excluded = linkedPayments(view);
  for (const id of adjustmentEntries(view)) excluded.add(id);
  if (!keepOutside) {
    for (const id of outsideEntries(view)) excluded.add(id);
  }
  return withUndos(view, excluded);
}

/**
 * What adjustments took off the budget from `from` through `to`, per
 * currency: their on-budget side, negative when they added money. Each
 * counts by the budget groups of its own day.
 */
export function adjustedSums(
  input: LedgerView,
  from: LocalDate,
  to: LocalDate,
  within: (t: Transaction) => boolean = () => true,
): Sums {
  const view = budgetView(input);
  const adjustments = adjustmentEntries(view);
  const sums: Sums = new Map();
  for (const t of view.ledger) {
    if (!adjustments.has(t.id)) continue;
    if (t.occurredOn < from || t.occurredOn > to || !within(t)) continue;
    const groups = groupsOn(view, t.occurredOn);
    for (const p of t.postings) {
      if (groups.get(p.accountId) === 'on') {
        add(sums, p.amount.currency, -BigInt(p.amount.amountMinor));
      }
    }
  }
  return sums;
}

// The ledger's refunds, remembered: a chart asks for them once a day.
const refundMemo = new WeakMap<
  readonly Transaction[],
  Readonly<{
    length: number;
    chart: LedgerView['chart'];
    ids: ReadonlySet<TransactionId>;
  }>
>();

function refundEntries(view: LedgerView): ReadonlySet<TransactionId> {
  const known = refundMemo.get(view.ledger);
  if (known?.length === view.ledger.length && known.chart === view.chart) {
    return known.ids;
  }
  const ids = new Set(
    view.ledger.filter((t) => isRefund(view.chart, t)).map((t) => t.id),
  );
  refundMemo.set(view.ledger, {
    length: view.ledger.length,
    chart: view.chart,
    ids,
  });
  return ids;
}

/**
 * The part of an entry's spending that is spread over the days left, in the
 * default currency, when the entry counts `worth` in all. What savings paid
 * comes off the first lines first, as it does for budgets. An undo's legs are
 * negative, and so is its part.
 */
function spreadPart(
  t: Transaction,
  values: readonly (bigint | null)[],
  groups: ReadonlyMap<AccountId, string>,
  expenseAccounts: ReadonlySet<AccountId>,
  worth: bigint,
): bigint {
  const lines = t.postings.flatMap((p, i) =>
    expenseAccounts.has(p.accountId)
      ? [{ spread: p.spread === true, value: values[i] ?? 0n }]
      : [],
  );
  if (!lines.some((line) => line.spread)) return 0n;
  if (lines.every((line) => line.spread)) return worth;
  const sign = t.kind === 'reversal' ? -1n : 1n;
  let fromSavings = 0n;
  for (const [i, p] of t.postings.entries()) {
    const value = sign * (values[i] ?? 0n);
    if (groups.get(p.accountId) === 'off' && value < 0n) fromSavings -= value;
  }
  let part = 0n;
  for (const line of lines) {
    const full = sign * line.value;
    const cut = fromSavings < full ? fromSavings : full;
    fromSavings -= cut;
    if (line.spread) part += full - cut;
  }
  const most = sign * worth;
  return sign * (part < most ? part : most);
}

/** Spending that counts against its own day: `kept` less what is spread. */
export function everyday(
  value: Readonly<{ kept: Valued; spread: Valued }>,
): Valued {
  const own = valued();
  merge(own, value.kept);
  own.value -= value.spread.value;
  for (const [code, amount] of value.spread.unvalued) {
    count(own, null, code, -amount);
  }
  return own;
}

/**
 * What left the budget as spending from `from` through `to`: the on-budget
 * side of every entry that reaches an Expenses account, less its undo;
 * balance adjustments are not spending and never count. Each entry counts by
 * the budget groups of its own day. `kept` is the same without the
 * `excluded` entries, found in the same pass.
 *
 * A refund (ADR 0045) only takes back spending of its own day: it lowers
 * both by what came back on the day of its purchase, at most what the
 * purchase counted. The rest is money coming in, like income, and is
 * `returned`, so neither figure is ever below zero because of a refund.
 *
 * The figures come per currency and as `value`, in the default currency:
 * what each entry cost as seen on `asOf` (ADR 0050). `value.spread` is the
 * part of `value.kept` that is spread over the days left (ADR 0054).
 */
export function spentSums(
  input: LedgerView,
  from: LocalDate,
  to: LocalDate,
  excluded: ReadonlySet<TransactionId> = new Set(),
  /** Only entries it accepts count: a cycle's part of its paycheck's day. */
  within: (t: Transaction) => boolean = () => true,
  /** The day asked about, when `to` is an earlier day. */
  asOf: LocalDate = to,
): {
  spent: Sums;
  kept: Sums;
  returned: Sums;
  value: { spent: Valued; kept: Valued; returned: Valued; spread: Valued };
} {
  const view = budgetView(input);
  const valuation = valuationOf(view, asOf);
  const groupsByDay = new Map<LocalDate, ReturnType<typeof groupsOn>>();
  const groupsByDate = (date: LocalDate) => {
    let groups = groupsByDay.get(date);
    if (groups === undefined) {
      groups = groupsOn(view, date);
      groupsByDay.set(date, groups);
    }
    return groups;
  };
  const expenseAccounts = new Set(
    [...view.chart.values()]
      .filter((a) => a.systemRole === 'expenses')
      .map((a) => a.id),
  );
  const receivables = new Set(
    [...view.chart.values()]
      .filter((a) => a.systemRole === 'receivables')
      .map((a) => a.id),
  );
  const spent: Sums = new Map();
  const kept: Sums = new Map();
  const value = {
    spent: valued(),
    kept: valued(),
    returned: valued(),
    spread: valued(),
  };
  const adjustments = adjustmentEntries(view);
  // A refund and its undo are left out here and read below.
  const refundIds = refundEntries(view);
  // What each entry counted, for its refunds of the same day to take back.
  type Own = {
    on: LocalDate;
    spent: Sums;
    kept: Sums;
    value: [bigint, bigint];
    /** The spread part of its kept value, and the categories it is in. */
    spread: bigint;
    spreadIn: ReadonlySet<CategoryId | null>;
  };
  const counted = new Map<TransactionId, Own>();
  // A chart reads one day at a time, so a single day is looked up.
  const inRange =
    from === to ? (entriesByDay(view.ledger).get(from) ?? []) : view.ledger;
  for (const t of inRange) {
    if (t.occurredOn < from || t.occurredOn > to || !within(t)) continue;
    if (adjustments.has(t.id)) continue;
    if (refundIds.has(t.id)) continue;
    if (t.reversesId !== null && refundIds.has(t.reversesId)) continue;
    if (!t.postings.some((p) => expenseAccounts.has(p.accountId))) continue;
    const groups = groupsByDate(t.occurredOn);
    const keep = !excluded.has(t.id);
    const values = valuation.values(t);
    // The cash side of a split bill includes what people owe back; that
    // part is a loan, not spending (ADR 0024). Money paid from savings is
    // not counted at all, so the loan part is only taken off what was.
    const cash: Sums = new Map();
    const lent: Sums = new Map();
    let cashValue = 0n;
    let lentValue = 0n;
    let unvalued = false;
    for (const [i, p] of t.postings.entries()) {
      const amount = BigInt(p.amount.amountMinor);
      const worth = values[i];
      if (groups.get(p.accountId) === 'on') {
        add(cash, p.amount.currency, -amount);
        if (worth === null || worth === undefined) unvalued = true;
        else cashValue -= worth;
      } else if (receivables.has(p.accountId)) {
        add(lent, p.amount.currency, amount);
        if (worth === null || worth === undefined) unvalued = true;
        else lentValue += worth;
      }
    }
    const own: Own = {
      on: t.occurredOn,
      spent: new Map(),
      kept: new Map(),
      value: [0n, 0n],
      spread: 0n,
      spreadIn: new Set(
        t.postings.filter((p) => p.spread === true).map((p) => p.categoryId),
      ),
    };
    counted.set(t.id, own);
    let paidAny = false;
    for (const [currency, paid] of cash) {
      const amount = paid === 0n ? 0n : paid - (lent.get(currency) ?? 0n);
      paidAny ||= paid !== 0n;
      add(spent, currency, amount);
      add(own.spent, currency, amount);
      if (keep) {
        add(kept, currency, amount);
        add(own.kept, currency, amount);
      }
      if (unvalued) {
        count(value.spent, null, currency, amount);
        if (keep) count(value.kept, null, currency, amount);
        // Without a rate there is no value to divide, so the lines' own
        // amounts say how much of it is spread.
        if (keep && own.spreadIn.size > 0) {
          const legs = t.postings.filter((p) =>
            expenseAccounts.has(p.accountId),
          );
          const sum = (of: typeof legs) =>
            of.reduce((s, p) => s + BigInt(p.amount.amountMinor), 0n);
          const all = sum(legs);
          const part = sum(legs.filter((p) => p.spread === true));
          if (all !== 0n) {
            count(value.spread, null, currency, (amount * part) / all);
          }
        }
      }
    }
    if (!unvalued && paidAny) {
      const worth = cashValue - lentValue;
      value.spent.value += worth;
      own.value[0] = worth;
      if (keep) {
        value.kept.value += worth;
        own.value[1] = worth;
        own.spread = spreadPart(t, values, groups, expenseAccounts, worth);
        value.spread.value += own.spread;
      }
    }
  }
  const returned: Sums = new Map();
  if (refundIds.size > 0) {
    for (const { refund, purchaseId } of liveRefunds(view)) {
      const on = refund.occurredOn;
      if (on < from || on > to || !within(refund)) continue;
      const groups = groupsByDate(on);
      const purchase =
        purchaseId === null ? undefined : counted.get(purchaseId);
      const sameDay = purchase?.on === on ? purchase : undefined;
      const values = valuation.values(refund);
      for (const [i, p] of refund.postings.entries()) {
        if (groups.get(p.accountId) !== 'on') continue;
        const { currency } = p.amount;
        const back = BigInt(p.amount.amountMinor);
        const taken = (from: Sums | undefined, sums: Sums) => {
          if (from === undefined) return 0n;
          const left = from.get(currency) ?? 0n;
          const give = left < back ? left : back;
          if (give <= 0n) return 0n;
          from.set(currency, left - give);
          add(sums, currency, -give);
          return give;
        };
        const gave = taken(sameDay?.spent, spent);
        const gaveKept = taken(sameDay?.kept, kept);
        add(returned, currency, back - gave);
        const worth = values[i];
        if (worth === null || worth === undefined) {
          count(value.returned, null, currency, back - gave);
          count(value.spent, null, currency, -gave);
          count(value.kept, null, currency, -gaveKept);
          continue;
        }
        const takeValue = (at: 0 | 1, total: Valued) => {
          const left = sameDay?.value[at] ?? 0n;
          const give = left < worth ? left : worth;
          if (sameDay === undefined || give <= 0n) return 0n;
          sameDay.value[at] = left - give;
          total.value -= give;
          return give;
        };
        value.returned.value += worth - takeValue(0, value.spent);
        const keptBack = takeValue(1, value.kept);
        if (sameDay === undefined || sameDay.spread === 0n) continue;
        // The refund of a spread line comes off the spread part, as far as
        // each part reaches.
        const legs = refund.postings.filter((r) =>
          expenseAccounts.has(r.accountId),
        );
        const sum = (of: typeof legs) =>
          of.reduce((s, r) => s + BigInt(r.amount.amountMinor), 0n);
        const all = sum(legs);
        const inSpread = sum(
          legs.filter((r) => sameDay.spreadIn.has(r.categoryId)),
        );
        const everydayLeft = sameDay.value[1] + keptBack - sameDay.spread;
        let give = all === 0n ? 0n : (keptBack * inSpread) / all;
        if (give < keptBack - everydayLeft) give = keptBack - everydayLeft;
        if (give > sameDay.spread) give = sameDay.spread;
        sameDay.spread -= give;
        value.spread.value -= give;
      }
    }
  }
  return { spent, kept, returned, value };
}

/**
 * The due dates reserved on `date` in `cycle`, earlier cycles' carried-over
 * ones included, that have fallen due: not paid or skipped, earliest first.
 */
export function billsDueOn(
  view: LedgerView,
  cycle: Cycle,
  date: LocalDate,
): BillDue[] {
  const window = billWindow(cycle, date);
  const due: BillDue[] = [];
  for (const bill of view.bills) {
    for (const dueOn of billDueDates(bill, window)) {
      if (dueOn > date) break;
      if (!isSettled(bill, dueOn, date)) {
        const part = billPaid(bill, dueOn, date);
        due.push({
          billId: bill.id,
          dueOn,
          amount: billLeft(bill, dueOn, date),
          ...(part.amountMinor > 0 ? { partPaid: part } : {}),
        });
      }
    }
  }
  return due.sort(
    (a, b) =>
      a.dueOn.localeCompare(b.dueOn) || a.billId.localeCompare(b.billId),
  );
}

/**
 * Every due date of the cycle as seen on `date`, with its payment or skip
 * day. A carried-over one is listed while it is open, and after that when it
 * was paid or skipped during this cycle.
 */
export function billsInCycle(
  view: LedgerView,
  cycle: Cycle,
  date: LocalDate,
): CycleBill[] {
  const window = billWindow(cycle, date);
  const bills: CycleBill[] = [];
  for (const bill of view.bills) {
    for (const dueOn of billDueDates(bill, window)) {
      const state = billDue(bill, dueOn);
      // Settled on the day of its last payment.
      const paidOn = state.settled
        ? state.payments
            .map((p) => p.paidOn)
            .sort()
            .at(-1)
        : undefined;
      const skippedOn = bill.skips?.find((s) => s.dueOn === dueOn)?.skippedOn;
      const settledOn = paidOn ?? skippedOn;
      if (
        dueOn < cycle.openedOn &&
        settledOn !== undefined &&
        settledOn < cycle.openedOn
      ) {
        continue;
      }
      const part = billPaid(bill, dueOn, date);
      const partPaid = !state.settled && part.amountMinor > 0;
      bills.push({
        billId: bill.id,
        dueOn,
        amount: partPaid ? billLeft(bill, dueOn, date) : state.amount,
        ...(partPaid ? { partPaid: part } : {}),
        paidOn: paidOn ?? null,
        skippedOn: skippedOn ?? null,
      });
    }
  }
  return bills.sort(
    (a, b) =>
      a.dueOn.localeCompare(b.dueOn) || a.billId.localeCompare(b.billId),
  );
}

export function toFigure(
  view: LedgerView,
  sums: ReadonlyMap<CurrencyCode, bigint>,
  date: LocalDate,
): Figure {
  return totalOn(
    view.rates,
    [...sums].map(([currency, sum]) => money(Number(sum), currency)),
    view.settings.defaultCurrency,
    date,
  );
}

/** Available budget at the end of `date`, as seen from `today`. */
export function availableOn(
  input: LedgerView,
  date: LocalDate,
  today: LocalDate,
): Figure {
  const view = budgetView(input);
  return toFigure(view, availableSums(view, cyclesOf(view, today), date), date);
}

// Rounds down (toward negative infinity) so a daily figure never promises
// more than is there; the spare minor units show up in later days.
export function perDay(amount: Money, days: number): Money {
  const total = BigInt(amount.amountMinor);
  const n = BigInt(days);
  let quotient = total / n;
  if (total % n !== 0n && total < 0n) quotient -= 1n;
  return money(Number(quotient), amount.currency);
}

export function minus(a: Money, b: Money): Money {
  return money(a.amountMinor - b.amountMinor, a.currency);
}

/** Today's figures for the user's local day at `now`. */
export function dailyFigures(
  view: LedgerView,
  now: Date,
  timeZone: string,
): DailyFigures {
  return dailyFiguresOn(view, localDateIn(now, timeZone));
}

// What was free just before each entry that has an expense line, in the
// default currency: what the counted accounts hold after it, less unpaid
// reserved bills, at the rate of today, plus what the entry itself took (its
// value, ADR 0050). So an entry is only short of free money when it left the
// accounts short, however rates moved since. A cover reads it. Entries are
// taken in time order, the order the budgets are folded in.
function availableBeforeEntries(
  view: LedgerView,
  cycles: readonly Cycle[],
  today: LocalDate,
): Map<TransactionId, bigint> {
  // A loan needs cover too, so entries that lend are looked at as well.
  const expenses = new Set(
    [...view.chart.values()]
      .filter(
        (a) => a.systemRole === 'expenses' || a.systemRole === 'receivables',
      )
      .map((a) => a.id),
  );
  const running = new Map<AccountId, bigint>();
  const before = new Map<TransactionId, bigint>();
  const groupsByDate = new Map<LocalDate, ReturnType<typeof groupsOn>>();
  const valuation = valuationOf(view, today);
  const sorted = entriesInOrder(view.ledger);
  for (const t of sorted) {
    if (t.occurredOn > today) break;
    for (const p of t.postings) {
      running.set(
        p.accountId,
        (running.get(p.accountId) ?? 0n) + BigInt(p.amount.amountMinor),
      );
    }
    if (!t.postings.some((p) => expenses.has(p.accountId))) continue;
    let groups = groupsByDate.get(t.occurredOn);
    if (groups === undefined) {
      groups = groupsOn(view, t.occurredOn);
      groupsByDate.set(t.occurredOn, groups);
    }
    const counted: Sums = new Map();
    for (const [id, balance] of running) {
      const currency = view.chart.get(id)?.currency;
      if (groups.get(id) === 'on' && currency !== undefined) {
        add(counted, currency, balance);
      }
    }
    const owed: Sums = new Map();
    for (const [id, balance] of running) {
      const account = view.chart.get(id);
      if (account?.systemRole === 'payables') {
        add(owed, account.currency, -balance);
      }
    }
    let took = 0n;
    const values = valuation.values(t);
    for (const [i, p] of t.postings.entries()) {
      if (groups.get(p.accountId) === 'on') took -= values[i] ?? 0n;
    }
    const sums = lessReserved(view, cycles, t.occurredOn, counted, owed);
    before.set(
      t.id,
      BigInt(toFigure(view, sums, today).amount.amountMinor) + took,
    );
  }
  return before;
}

/**
 * The budget figures for the period holding `today`, leaving out the entries
 * pace leaves out (linked bill payments, reconcile adjustments, and
 * outside-funded expenses unless the settings let them consume budgets).
 * Null when the view has no budgets.
 */
export function budgetFold(
  input: LedgerView,
  today: LocalDate,
): BudgetFold | null {
  const view = budgetView(input);
  if (view.budgets === undefined || view.budgets.budgets.length === 0) {
    return null;
  }
  const cycles = cyclesOf(view, today);
  let before: Map<TransactionId, bigint> | undefined;
  return foldBudgets(view, today, {
    excluded: paceExclusions(
      view,
      view.settings.outsideConsumesBudgets === true,
    ),
    // Only worked out when an entry actually needs cover.
    availableBefore: (id) => {
      before ??= availableBeforeEntries(view, cycles, today);
      return before.get(id) ?? 0n;
    },
  });
}

type DailyBase = Readonly<{
  mode: DailyMode;
  /** Set-aside holds, and available less them. */
  held: Money;
  free: Money;
  /** What the daily number divides after today's spending, and before. */
  available: Money;
  startOfDay: Money;
  /** Today's spending that counts against the daily number. */
  spentToday: Money;
  fold: BudgetFold | null;
}>;

/**
 * What the daily number divides, by the daily-number mode (docs/domain.md
 * "Daily usable"). Without budgets every mode but the daily-budgets one
 * gives the same figures as before budgets existed.
 */
function dailyBase(
  view: LedgerView,
  today: LocalDate,
  figures: Readonly<{
    available: Money;
    startOfDay: Money;
    spentToday: Money;
    fold: BudgetFold | null;
    /** The entries dated today that belong to the cycle (ADR 0039). */
    todaysEntries: ReadonlySet<TransactionId>;
  }>,
): DailyBase {
  const { fold } = figures;
  const currency = view.settings.defaultCurrency;
  const mode = view.settings.dailyMode ?? 'free';
  const lines = fold?.lines ?? [];
  const held = lines.reduce((sum, line) => sum + heldBy(line), 0n);
  const free = money(figures.available.amountMinor - Number(held), currency);
  // A loan lowers the day's start like a transfer to savings (ADR 0024); it
  // is not spending, so it never counts against the day.
  const todays = (fold?.spend ?? []).filter(
    (line) =>
      line.date === today &&
      !line.loan &&
      // Spread spending already left free money and counts against no day.
      !line.spread &&
      figures.todaysEntries.has(line.entryId),
  );
  // Today's refunds of today's purchases take their spending back.
  const returned = (fold?.refills ?? []).filter(
    (refill) =>
      refill.refund !== undefined &&
      refill.refund.on === today &&
      figures.todaysEntries.has(refill.refund.entryId) &&
      todays.some((line) => line.entryId === refill.refund?.purchaseId),
  );
  const paidByHolds =
    todays.reduce((sum, line) => sum + line.fromHold, 0n) -
    returned.reduce((sum, r) => sum + (r.refund?.toHold ?? 0n), 0n);
  // A partly refunded split can leave the holds more than the day's own part.
  const spentOwn = BigInt(figures.spentToday.amountMinor);
  const fromHolds =
    paidByHolds > spentOwn && spentOwn >= 0n ? spentOwn : paidByHolds;
  const common = { mode, fold, held: money(Number(held), currency), free };
  if (mode === 'pool-minus-bills') {
    return {
      ...common,
      available: figures.available,
      startOfDay: figures.startOfDay,
      spentToday: figures.spentToday,
    };
  }
  if (mode === 'free') {
    // Money paid out of a set-aside hold was never in free money, so it is
    // neither spending against the daily number nor part of its start.
    const dailySpent = BigInt(figures.spentToday.amountMinor) - fromHolds;
    return {
      ...common,
      available: free,
      startOfDay: money(
        figures.startOfDay.amountMinor - Number(held) - Number(fromHolds),
        currency,
      ),
      spentToday: money(Number(dailySpent), currency),
    };
  }
  // Daily budgets only: what the daily budgets have left, spending outside
  // them leaves the number alone.
  const daily = new Set(
    lines.filter((l) => l.budget.mode === 'daily').map((l) => l.budget.id),
  );
  const left = lines
    .filter((l) => l.budget.mode === 'daily')
    .reduce((sum, line) => sum + leftOf(line), 0n);
  // Spending in a daily budget counts against it, and so does what its
  // shortfall took from another daily budget.
  const takenBack = returned.reduce(
    (sum, r) => sum + (r.refund?.toDaily ?? 0n),
    0n,
  );
  const spent = todays.reduce((sum, line) => {
    const ownDaily =
      line.budgetId !== null && daily.has(line.budgetId) ? line.own : 0n;
    const coveredByDaily = line.covers.reduce(
      (total, take) =>
        take.source !== 'free' && daily.has(take.source)
          ? total + take.amount
          : total,
      0n,
    );
    return sum + ownDaily + coveredByDaily;
  }, -takenBack);
  return {
    ...common,
    available: money(Number(left), currency),
    startOfDay: money(Number(left + spent), currency),
    spentToday: money(Number(spent), currency),
  };
}

export function dailyFiguresOn(
  input: LedgerView,
  today: LocalDate,
): DailyFigures {
  const view = budgetView(input);
  const cycles = cyclesOf(view, today);
  const cycle = cycleOn(cycles, today);
  const overdue = today > cycle.payday;
  const cycleEnd = cycleEndOn(cycle, today);
  const daysLeft = Math.max(1, daysBetween(today, cycleEnd));

  const onBudgetNative = onBudgetSums(view, today);
  const availableNative = availableSums(view, cycles, today);
  const excluded = paceExclusions(view);
  // Linked bill payments and their undos are left out of today's spending
  // as they are of pace: the bill's reserve already left the budget, so
  // paying it moves neither the allowance nor what is left today.
  // On the day a paycheck opens the cycle, only entries from the paycheck on
  // are the cycle's (ADR 0039).
  const span = cycleSpan(view.ledger, cycles, cycle, today);
  const todays = spentSums(view, today, today, excluded, span.has).value;
  // The same day with only the bill payments left out: the difference is them.
  const unbilled = spentSums(
    view,
    today,
    today,
    billPaymentEntries(view),
    span.has,
  ).value;
  const cycled = spentSums(
    view,
    cycle.openedOn,
    today,
    excluded,
    span.has,
  ).value;
  const currency = view.settings.defaultCurrency;

  const onBudget = toFigure(view, onBudgetNative, today);
  const available = toFigure(view, availableNative, today);
  // What is spread over the days left is not today's: it only lowers what
  // is available, so the allowance carries it.
  const spentToday = figureOf(everyday(todays), currency);
  const spreadToday = figureOf(todays.spread, currency);
  const billsPaidToday = money(
    Number(unbilled.spent.value - unbilled.kept.value),
    currency,
  );
  const cycleSpent = figureOf(cycled.spent, currency);
  const paceSpent = figureOf(everyday(cycled), currency);
  const cycleSpread = figureOf(cycled.spread, currency);
  // The start of the day counts everything the cycle has dated today except
  // spending, so a paycheck that lands today is in today's allowance.
  const startOfDay = money(
    available.amount.amountMinor + spentToday.amount.amountMinor,
    currency,
  );
  const base = dailyBase(view, today, {
    available: available.amount,
    startOfDay,
    spentToday: spentToday.amount,
    fold: budgetFold(view, today),
    todaysEntries: new Set(
      view.ledger
        .filter((t) => t.occurredOn === today && span.has(t))
        .map((t) => t.id),
    ),
  });
  const todayAllowance = perDay(base.startOfDay, daysLeft);

  return {
    today,
    cycle,
    cycleEnd,
    overdue,
    daysLeft,
    available: available.amount,
    onBudget: onBudget.amount,
    // The difference rather than its own conversion, so the split always
    // adds up exactly in the default currency.
    reserved: minus(onBudget.amount, available.amount),
    startOfDay: base.startOfDay,
    spentToday: spentToday.amount,
    spreadToday: spreadToday.amount,
    billsPaidToday,
    todayAllowance,
    leftToday: minus(todayAllowance, base.spentToday),
    liveDaily: perDay(base.available, daysLeft),
    cycleSpent: cycleSpent.amount,
    paceSpent: paceSpent.amount,
    cycleSpread: cycleSpread.amount,
    billsDue: billsDueOn(view, cycle, today),
    cycleBills: billsInCycle(view, cycle, today),
    held: base.held,
    free: base.free,
    dailyMode: base.mode,
    dailyBase: base.available,
    dailySpentToday: base.spentToday,
    missingRates: [
      ...new Set([
        ...(base.fold?.missingRates ?? []),
        ...onBudget.missingRates,
        ...available.missingRates,
        ...spentToday.missingRates,
        ...cycleSpent.missingRates,
        ...paceSpent.missingRates,
      ]),
    ].sort(),
  };
}

/**
 * How much recording `entry` would lower today's "left today" figure, in
 * the default currency; negative when it would raise it. The figures come
 * from the same projection before and after, so an entry is described
 * exactly as it will count: a write-off from an on-budget account is
 * spending, a transfer to savings lowers the allowance (docs/domain.md
 * "Daily usable"). `view.chart` must hold every account the entry posts to.
 */
export function leftTodayDrop(
  view: LedgerView,
  today: LocalDate,
  entry: Transaction,
): Money {
  return leftTodayChange(view, today, entry).drop;
}

/** Left today before and after recording `entry`, and the drop between. */
export function leftTodayChange(
  view: LedgerView,
  today: LocalDate,
  entry: Transaction,
): { before: Money; after: Money; drop: Money } {
  const before = dailyFiguresOn(view, today).leftToday;
  const after = dailyFiguresOn(
    { ...view, ledger: [...view.ledger, entry] },
    today,
  ).leftToday;
  return { before, after, drop: minus(before, after) };
}
