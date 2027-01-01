import { lazyRouteComponent } from '@tanstack/react-router';

// Screens load on demand so the first page carries only the shell. They are
// here, not in the router, so that the warm-up can load one ahead.

export const Dashboard = lazyRouteComponent(
  () => import('./screens/dashboard/dashboard.tsx'),
  'Dashboard',
);
export const AccountsScreen = lazyRouteComponent(
  () => import('./screens/accounts/accounts-screen.tsx'),
  'AccountsScreen',
);
export const BudgetScreen = lazyRouteComponent(
  () => import('./screens/budget/budget-screen.tsx'),
  'BudgetScreen',
);
export const ReportsScreen = lazyRouteComponent(
  () => import('./screens/reports/reports-screen.tsx'),
  'ReportsScreen',
);
export const SettingsScreen = lazyRouteComponent(
  () => import('./screens/settings/settings-screen.tsx'),
  'SettingsScreen',
);
export const ThemeEditorScreen = lazyRouteComponent(
  () => import('./screens/settings/theme-editor-screen.tsx'),
  'ThemeEditorScreen',
);
export const SetupScreen = lazyRouteComponent(
  () => import('./screens/setup/setup-screen.tsx'),
  'SetupScreen',
);
export const TransactionsScreen = lazyRouteComponent(
  () => import('./screens/transactions/transactions-screen.tsx'),
  'TransactionsScreen',
);
