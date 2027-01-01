import type { LocalDate } from '@allotr/shared';
import { monthRange } from '@/features/calendar/model';
import { worthDays } from '@/features/net-worth/model';
import {
  budgetsQuery,
  coversQuery,
  goalsQuery,
  poolsQuery,
} from '@/lib/budgets';
import { allIousQuery } from '@/lib/ious';
import {
  accountsQuery,
  allAccountsQuery,
  allCategoriesQuery,
  allPayeesQuery,
  calendarQuery,
  categoriesQuery,
  cycleDaysQuery,
  cyclesQuery,
  entriesOnQuery,
  ledgerQuery,
  ledgerSettingsQuery,
  statementImportsQuery,
  tagsQuery,
  todayQuery,
} from '@/lib/ledger';
import { emergencyFundQuery, netWorthQuery } from '@/lib/plan';
import { remindersQuery } from '@/lib/reminders';
import {
  billMatchesQuery,
  billsQuery,
  ratesQuery,
  recurringQuery,
} from '@/lib/settings';
import { calendarSpan } from '../screens/dashboard/tiles/calendar-model.ts';
import { defaultPick, monthOf } from '../screens/reports/calendar-model.ts';
import {
  DEFAULT_REPORT_PERIOD,
  type ReportsSearch,
} from '../screens/reports/reports-search.ts';
import {
  reportCategoriesQuery,
  reportPayeesQuery,
} from '../screens/reports/summary-queries.ts';
import { cycleOf, reportParams } from '../screens/reports/summary-model.ts';
import { TREND_PERIODS } from '../screens/reports/trends-model.ts';
import { ledgerFilterOf } from '../screens/transactions/ledger-filter.ts';
import { periodRange } from '../screens/transactions/period.ts';
import {
  viewOf,
  type TransactionsSearch,
} from '../screens/transactions/search-params.ts';
import type { SubTab } from '../nav-items.ts';
import type { Load } from './load.ts';

// What each screen reads to draw itself, in the order it can be asked for.
// Every query is the one the screen itself uses, so the keys are the same.
// Lists are asked for their first page only, and what opens on a tap is left
// for the tap.

export async function dashboardPlan(load: Load): Promise<void> {
  const today = await load.query(todayQuery);
  await load.query(poolsQuery);
  await load.query(accountsQuery);
  await load.query(categoriesQuery);
  await load.query(budgetsQuery);
  await load.query(remindersQuery);
  await load.query(recurringQuery);
  await load.query(billsQuery);
  await load.query(emergencyFundQuery);
  if (today === undefined) return;
  await load.query(cycleDaysQuery(today.cycle.openedOn));
  await load.query(entriesOnQuery(today.today));
  const { month, to } = calendarSpan(today.today);
  await load.query(calendarQuery(month.from, to));
  await load.query(netWorthQuery(worthDays(today.cycle.openedOn, today.today)));
}

export async function accountsPlan(load: Load): Promise<void> {
  await load.query(accountsQuery);
  await load.query(poolsQuery);
  const today = await load.query(todayQuery);
  if (today === undefined) return;
  await load.query(netWorthQuery(worthDays(today.cycle.openedOn, today.today)));
}

export async function transactionsPlan(
  load: Load,
  search: TransactionsSearch,
): Promise<void> {
  const today = await load.query(todayQuery);
  const cycles = await load.query(cyclesQuery);
  await load.query(allAccountsQuery);
  await load.query(accountsQuery);
  await load.query(allCategoriesQuery);
  await load.query(categoriesQuery);
  const { range, filter } = ledgerFilterOf(
    viewOf(search),
    today?.today,
    cycles?.cycles,
  );
  if (range !== undefined && range !== null)
    await load.pages(ledgerQuery(filter));
}

export async function budgetPlan(
  load: Load,
  sub: SubTab<'budget'>,
): Promise<void> {
  switch (sub) {
    case 'budgets':
      await load.query(budgetsQuery);
      await load.query(categoriesQuery);
      await load.query(todayQuery);
      await load.query(coversQuery);
      return;
    case 'pools':
      await load.query(poolsQuery);
      await load.query(accountsQuery);
      await load.query(todayQuery);
      return;
    case 'bills':
      await load.query(todayQuery);
      await load.query(billsQuery);
      await load.query(accountsQuery);
      await load.query(categoriesQuery);
      await load.query(billMatchesQuery);
      await load.query(recurringQuery);
      return;
    case 'goals':
      await load.query(goalsQuery);
      await load.query(todayQuery);
      await load.query(poolsQuery);
      await load.query(accountsQuery);
      return;
    case 'ious':
      await load.query(allIousQuery);
      return;
    case 'cover-order':
      await load.query(budgetsQuery);
      await load.query(categoriesQuery);
      await load.query(accountsQuery);
  }
}

export async function reportsPlan(
  load: Load,
  sub: SubTab<'reports'>,
  search: ReportsSearch,
): Promise<void> {
  const cycles = await load.query(cyclesQuery);
  if (sub === 'cycles') return;
  const today = await load.query(todayQuery);
  if (today === undefined || cycles === undefined) return;
  if (sub === 'calendar') {
    await calendarTab(load, today.today, search.day);
    return;
  }
  const period = search.period ?? DEFAULT_REPORT_PERIOD;
  const range = periodRange(period, today.today, cycles.cycles);
  if (sub === 'plan') {
    await load.query(budgetsQuery);
    await load.query(categoriesQuery);
    if (range !== null)
      await load.query(netWorthQuery(worthDays(range.from, today.today)));
    return;
  }
  const params = reportParams(period, range);
  if (params === null) return;
  await load.query(
    reportCategoriesQuery(params, sub === 'trends' ? TREND_PERIODS : 1),
  );
  await load.query(categoriesQuery);
  if (sub === 'trends') return;
  await load.query(budgetsQuery);
  await load.query(reportPayeesQuery(params));
  if (params.period === 'cycle') {
    const cycle = cycleOf(period, cycles.cycles);
    if (cycle !== null) await load.query(cycleDaysQuery(cycle.openedOn));
  } else if (range?.from !== undefined && range.to !== undefined) {
    await load.query(calendarQuery(range.from, range.to));
  }
}

async function calendarTab(
  load: Load,
  today: LocalDate,
  asked: LocalDate | undefined,
): Promise<void> {
  const month = monthOf(asked ?? today);
  const span = monthRange(month);
  await load.query(calendarQuery(span.from, span.to));
  await load.query(billsQuery);
  await load.query(accountsQuery);
  await load.query(categoriesQuery);
  await load.query(entriesOnQuery(asked ?? defaultPick(month, today)));
}

export async function settingsPlan(
  load: Load,
  sub: SubTab<'settings'>,
): Promise<void> {
  switch (sub) {
    case 'money':
      await load.query(ledgerSettingsQuery);
      await load.query(todayQuery);
      await load.query(ratesQuery);
      return;
    case 'categories':
      await load.query(categoriesQuery);
      await load.query(budgetsQuery);
      await load.query(allPayeesQuery);
      await load.query(tagsQuery);
      return;
    case 'policies':
      await load.query(ledgerSettingsQuery);
      await load.query(tagsQuery);
      return;
    case 'data':
      await load.query(allAccountsQuery);
      await load.query(ledgerSettingsQuery);
      await load.query(statementImportsQuery);
      return;
    case 'app':
      // The themes are read with the look, before any screen.
      return;
  }
}
