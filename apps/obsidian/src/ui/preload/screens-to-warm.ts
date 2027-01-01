import { validateReportsSearch } from '../screens/reports/reports-search.ts';
import { validateTransactionsSearch } from '../screens/transactions/search-params.ts';
import { subTabs } from '../nav-items.ts';
import {
  AccountsScreen,
  BudgetScreen,
  Dashboard,
  ReportsScreen,
  SettingsScreen,
  TransactionsScreen,
} from '../screens.ts';
import {
  accountsPlan,
  budgetPlan,
  dashboardPlan,
  reportsPlan,
  settingsPlan,
  transactionsPlan,
} from './plans.ts';
import type { WarmScreen } from './warm-up.ts';

/** The main screens as they open from the navigation, in its order. */
export const screensToWarm: readonly WarmScreen[] = [
  { code: () => Dashboard.preload?.(), data: dashboardPlan },
  { code: () => AccountsScreen.preload?.(), data: accountsPlan },
  {
    code: () => TransactionsScreen.preload?.(),
    data: (load) => transactionsPlan(load, validateTransactionsSearch({})),
  },
  {
    code: () => BudgetScreen.preload?.(),
    data: (load) => budgetPlan(load, subTabs.budget[0]),
  },
  {
    code: () => ReportsScreen.preload?.(),
    data: (load) =>
      reportsPlan(load, subTabs.reports[0], validateReportsSearch({})),
  },
  {
    code: () => SettingsScreen.preload?.(),
    data: (load) => settingsPlan(load, subTabs.settings[0]),
  },
];
