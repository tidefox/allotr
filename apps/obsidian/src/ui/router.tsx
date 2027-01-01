import type { QueryClient } from '@tanstack/react-query';
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  lazyRouteComponent,
  Link,
  Outlet,
  redirect,
  useRouter,
  type ErrorComponentProps,
  type RouterHistory,
} from '@tanstack/react-router';
import { validateAccountsSearch } from './screens/accounts/search-params.ts';
import { validateReportsSearch } from './screens/reports/reports-search.ts';
import { validateTransactionsSearch } from './screens/transactions/search-params.ts';
import { createLoad, nextTask, type Load } from './preload/load.ts';
import {
  accountsPlan,
  budgetPlan,
  dashboardPlan,
  reportsPlan,
  settingsPlan,
  transactionsPlan,
} from './preload/plans.ts';
import {
  AccountsScreen,
  BudgetScreen,
  Dashboard,
  ReportsScreen,
  SettingsScreen,
  SetupScreen,
  ThemeEditorScreen,
  TransactionsScreen,
} from './screens.ts';
import { AppShell } from './shell/app-shell.tsx';
import { isSubTab, subTabs } from './nav-items.ts';
import { queryOrCached } from '@/lib/query-client';
import { sessionQuery } from '@/lib/session';
import { setupQuery } from '@/lib/setup';
import { Button } from '@/components/buttons';
import { CenterTile } from '@/components/center-tile';
import { errorMessage } from '@/lib/problem';
import { t } from '@/messages/t';

// The route tree (docs/ui.md §6).

export type RouterContext = { queryClient: QueryClient };

// A loader starts a screen's reads as soon as the user is about to open it
// (hover, focus or touch) and never holds the screen back. Opening it needs no
// loader: the screen asks for itself.
function ahead(
  { context, preload }: { context: RouterContext; preload: boolean },
  plan: (load: Load) => Promise<void>,
): void {
  if (preload)
    void plan(createLoad(context.queryClient, nextTask)).catch(() => undefined);
}

// A failed guard offers a retry instead of a dead end. Invalidating runs the guards again.
function RouteError({ error }: ErrorComponentProps) {
  const router = useRouter();
  return (
    <CenterTile title={t('errors.pageTitle')}>
      <p className="mt-2 text-text-muted">{errorMessage(error)}</p>
      <Button
        className="mt-3"
        onPress={() => {
          void router.invalidate();
        }}
      >
        {t('errors.retry')}
      </Button>
    </CenterTile>
  );
}

const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: Outlet,
  errorComponent: RouteError,
  notFoundComponent: () => (
    <CenterTile title={t('notFound.title')}>
      <Link to="/" className="underline underline-offset-4">
        {t('notFound.home')}
      </Link>
    </CenterTile>
  ),
});

// Every screen lives under this pathless layout, so the session is loaded
// once and shared through the route context.
const appRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: '_app',
  // Setup is asked for along with the session, not after it, by the pages
  // that need it.
  beforeLoad: async ({ context, location }) => {
    const setup =
      location.pathname === '/' || location.pathname === '/setup'
        ? queryOrCached(context.queryClient, setupQuery)
        : undefined;
    // The page that awaits it says what went wrong.
    setup?.catch(() => undefined);
    return {
      session: await queryOrCached(context.queryClient, sessionQuery),
      setup,
    };
  },
  component: AppShell,
});

// A new ledger starts in setup. Other routes stay reachable during it.
const dashboardRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/',
  beforeLoad: async ({ context }) => {
    const { finished } = await (context.setup ??
      queryOrCached(context.queryClient, setupQuery));
    if (!finished) throw redirect({ to: '/setup' });
  },
  loader: (args) => {
    ahead(args, dashboardPlan);
  },
  component: Dashboard,
});

const budgetIndex = createRoute({
  getParentRoute: () => appRoute,
  path: '/budget',
  beforeLoad: () => {
    throw redirect({ to: '/budget/$sub', params: { sub: subTabs.budget[0] } });
  },
});
const budgetRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/budget/$sub',
  beforeLoad: ({ params }) => {
    if (!isSubTab('budget', params.sub)) throw redirect({ to: '/budget' });
  },
  loader: (args) => {
    const { sub } = args.params;
    if (isSubTab('budget', sub)) ahead(args, (load) => budgetPlan(load, sub));
  },
  component: BudgetScreen,
});

const reportsIndex = createRoute({
  getParentRoute: () => appRoute,
  path: '/reports',
  beforeLoad: () => {
    throw redirect({
      to: '/reports/$sub',
      params: { sub: subTabs.reports[0] },
    });
  },
});
const reportsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/reports/$sub',
  validateSearch: validateReportsSearch,
  beforeLoad: ({ params }) => {
    if (!isSubTab('reports', params.sub)) throw redirect({ to: '/reports' });
  },
  loaderDeps: ({ search }) => search,
  loader: (args) => {
    const { sub } = args.params;
    if (isSubTab('reports', sub))
      ahead(args, (load) => reportsPlan(load, sub, args.deps));
  },
  component: ReportsScreen,
});

const settingsIndex = createRoute({
  getParentRoute: () => appRoute,
  path: '/settings',
  beforeLoad: () => {
    throw redirect({
      to: '/settings/$sub',
      params: { sub: subTabs.settings[0] },
    });
  },
});
const settingsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/settings/$sub',
  beforeLoad: ({ params }) => {
    if (!isSubTab('settings', params.sub)) throw redirect({ to: '/settings' });
  },
  loader: (args) => {
    const { sub } = args.params;
    if (isSubTab('settings', sub))
      ahead(args, (load) => settingsPlan(load, sub));
  },
  component: SettingsScreen,
});
const themeNewRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/settings/themes/new',
  component: () => <ThemeEditorScreen />,
});
const themeEditRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/settings/themes/$id',
  component: function ThemeEdit() {
    const { id } = themeEditRoute.useParams();
    return <ThemeEditorScreen id={id} />;
  },
});

// Accounts keeps its first sub-tab ("all") at the bare path.
const accountsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/accounts',
  validateSearch: validateAccountsSearch,
  loader: (args) => {
    ahead(args, accountsPlan);
  },
  component: AccountsScreen,
});
const accountsSubRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/accounts/$sub',
  validateSearch: validateAccountsSearch,
  beforeLoad: ({ params }) => {
    if (params.sub === 'all' || !isSubTab('accounts', params.sub))
      throw redirect({ to: '/accounts' });
  },
  loader: (args) => {
    ahead(args, accountsPlan);
  },
  component: AccountsScreen,
});

const transactionsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/transactions',
  // The filter, period, group and selection live in the URL (docs/ui.md §5).
  validateSearch: validateTransactionsSearch,
  loaderDeps: ({ search }) => search,
  loader: (args) => {
    ahead(args, (load) => transactionsPlan(load, args.deps));
  },
  component: TransactionsScreen,
});

const setupRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/setup',
  beforeLoad: async ({ context }) => {
    const setup = await (context.setup ??
      queryOrCached(context.queryClient, setupQuery));
    if (setup.finished) throw redirect({ to: '/' });
  },
  component: SetupScreen,
});

const devRoutes = import.meta.env.DEV
  ? [
      createRoute({
        getParentRoute: () => rootRoute,
        path: '/dev/components',
        component: lazyRouteComponent(
          () => import('./routes/dev-components.tsx'),
          'DevComponentsPage',
        ),
      }),
    ]
  : [];

const routeTree = rootRoute.addChildren([
  ...devRoutes,
  appRoute.addChildren([
    dashboardRoute,
    accountsRoute,
    accountsSubRoute,
    transactionsRoute,
    budgetIndex,
    budgetRoute,
    reportsIndex,
    reportsRoute,
    settingsIndex,
    settingsRoute,
    themeNewRoute,
    themeEditRoute,
    setupRoute,
  ]),
]);

export function createAppRouter(
  queryClient: QueryClient,
  history?: RouterHistory,
) {
  return createRouter({
    routeTree,
    ...(history === undefined ? {} : { history }),
    context: { queryClient },
    defaultPreload: 'intent',
  });
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
