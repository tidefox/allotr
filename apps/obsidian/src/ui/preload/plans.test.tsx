import {
  QueryClientProvider,
  skipToken,
  type QueryClient,
} from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import type { FunctionComponent } from 'react';
import { renderToString } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { startWithTwoUsers, type TwoUsers } from '../../api/testing/users.ts';
import { FrameWidthContext } from '@/components/use-frame-width';
import { ThemeProvider } from '@/components/theme-provider';
import { EmbedContext, setApiTransport, type EmbedHost } from '@/lib/embed';
import { appearanceQuery, themesQuery } from '@/lib/appearance';
import { createQueryClient } from '@/lib/query-client';
import { sessionQuery } from '@/lib/session';
import { Dashboard } from '@/screens/dashboard/dashboard';
import { AccountsScreen } from '@/screens/accounts/accounts-screen';
import { BudgetScreen } from '@/screens/budget/budget-screen';
import { ReportsScreen } from '@/screens/reports/reports-screen';
import { validateReportsSearch } from '@/screens/reports/reports-search';
import { SettingsScreen } from '@/screens/settings/settings-screen';
import { TransactionsScreen } from '@/screens/transactions/transactions-screen';
import { validateTransactionsSearch } from '@/screens/transactions/search-params';
import { subTabs } from '../nav-items.ts';
import { createLoad, type Load } from './load.ts';
import {
  accountsPlan,
  budgetPlan,
  dashboardPlan,
  reportsPlan,
  settingsPlan,
  transactionsPlan,
} from './plans.ts';

// A screen's preload must ask for what the screen asks for, under the same
// keys. So each screen is drawn once from what its preload left, against the
// API itself: a skeleton, or a read it still waits for, is a miss. All figures
// are made up.

// The app draws in the browser only, so its stores have no server snapshot.
vi.mock('react', async (original) => {
  const react = await original<typeof import('react')>();
  const useStore: typeof react.useSyncExternalStore = (
    subscribe,
    get,
    server,
  ) => react.useSyncExternalStore(subscribe, get, server ?? get);
  return { ...react, useSyncExternalStore: useStore };
});

// A screen's own controls go into the title strip, which is not drawn here.
vi.mock('@/shell/strip-controls', () => ({ StripControls: () => null }));

const NOW = new Date('2026-03-18T09:00:00.000Z');
const PHONE = 390;

let h: TwoUsers;

beforeAll(async () => {
  h = await startWithTwoUsers({ now: () => NOW });
  setApiTransport((input, init) => {
    const headers = new Headers(init?.headers);
    headers.set('x-test-user', 'alice');
    return Promise.resolve(h.app.request(input, { ...init, headers }));
  });
  const opened = await h.alice.post('/v1/accounts', {
    name: 'Wallet',
    currency: 'USD',
    budgetGroup: 'on',
    openingBalance: { amountMinor: 50_000, currency: 'USD' },
  });
  expect(opened.status).toBe(201);
});

afterAll(async () => {
  setApiTransport(undefined);
  await h.close();
});

const embed: EmbedHost = {
  themeTarget: {
    documentElement: {} as HTMLElement,
    querySelectorAll: () => [] as unknown as NodeListOf<Element>,
  },
  colorScheme: {
    prefersDark: () => false,
    subscribe: () => () => undefined,
  },
};

/** Draws `screen` once at `url`, as its first frame, on a phone. */
async function firstFrame(
  client: QueryClient,
  path: string,
  url: string,
  screen: FunctionComponent,
  validateSearch?: (search: Record<string, unknown>) => object,
) {
  const root = createRootRoute();
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({
        getParentRoute: () => root,
        path,
        component: screen,
        ...(validateSearch === undefined ? {} : { validateSearch }),
      }),
    ]),
    history: createMemoryHistory({ initialEntries: [url] }),
  });
  await router.load();
  const html = renderToString(
    <QueryClientProvider client={client}>
      <EmbedContext value={embed}>
        <ThemeProvider>
          <FrameWidthContext value={PHONE}>
            <RouterProvider router={router} />
          </FrameWidthContext>
        </ThemeProvider>
      </EmbedContext>
    </QueryClientProvider>,
  );
  // A screen that fails to draw would pass for one with nothing to wait for.
  expect(html).not.toContain('data-msg=');
  return html;
}

/** Reads the screen wants and has neither an answer nor a reason to wait. */
function missing(client: QueryClient) {
  return client
    .getQueryCache()
    .getAll()
    .filter((query) => {
      // Nothing observes a query in a first frame, so its options are what
      // say whether the screen means to read it.
      const { enabled, queryFn } = query.options as {
        enabled?: unknown;
        queryFn?: unknown;
      };
      return (
        query.state.data === undefined &&
        enabled !== false &&
        queryFn !== skipToken
      );
    })
    .map((query) => query.queryKey);
}

type Case = Readonly<{
  name: string;
  path: string;
  url: string;
  screen: FunctionComponent;
  plan: (load: Load) => Promise<void>;
  search?: (search: Record<string, unknown>) => object;
}>;

const cases: Case[] = [
  {
    name: 'dashboard',
    path: '/',
    url: '/',
    screen: Dashboard,
    plan: dashboardPlan,
  },
  {
    name: 'accounts',
    path: '/accounts',
    url: '/accounts',
    screen: AccountsScreen,
    plan: accountsPlan,
  },
  {
    name: 'transactions',
    path: '/transactions',
    url: '/transactions',
    screen: TransactionsScreen,
    plan: (load) => transactionsPlan(load, {}),
    search: validateTransactionsSearch,
  },
  ...subTabs.budget.map((sub): Case => ({
    name: `budget ${sub}`,
    path: '/budget/$sub',
    url: `/budget/${sub}`,
    screen: BudgetScreen,
    plan: (load) => budgetPlan(load, sub),
  })),
  ...subTabs.reports.map((sub): Case => ({
    name: `reports ${sub}`,
    path: '/reports/$sub',
    url: `/reports/${sub}`,
    screen: ReportsScreen,
    plan: (load) => reportsPlan(load, sub, {}),
    search: validateReportsSearch,
  })),
  {
    name: 'reports summary of the month',
    path: '/reports/$sub',
    url: '/reports/summary?period=month',
    screen: ReportsScreen,
    plan: (load) => reportsPlan(load, 'summary', { period: 'month' }),
    search: validateReportsSearch,
  },
  ...subTabs.settings.map((sub): Case => ({
    name: `settings ${sub}`,
    path: '/settings/$sub',
    url: `/settings/${sub}`,
    screen: SettingsScreen,
    plan: (load) => settingsPlan(load, sub),
  })),
];

/** A client as the shell leaves it: signed in, with the look read. */
async function client() {
  const queryClient = createQueryClient();
  const { user } = await queryClient.query(sessionQuery);
  await queryClient.query(appearanceQuery(user.id));
  await queryClient.query(themesQuery(user.id));
  return queryClient;
}

describe('a screen after its preload', () => {
  it.each(cases)(
    '$name draws without waiting',
    async ({ path, url, screen, plan, search }) => {
      const warmed = await client();
      await plan(createLoad(warmed, () => Promise.resolve()));
      const html = await firstFrame(warmed, path, url, screen, search);
      expect(html).not.toContain('skeleton');
      expect(html).not.toContain('aria-busy="true"');
      // Not read ahead: the small trend beside each account of a pool, one
      // read an account, drawn into its own room as it arrives.
      expect(missing(warmed).filter((key) => key[2] !== 'history')).toEqual([]);
    },
  );

  it('would show a skeleton without it', async () => {
    const cold = await client();
    const html = await firstFrame(
      cold,
      '/transactions',
      '/transactions',
      TransactionsScreen,
      validateTransactionsSearch,
    );
    expect(html).toContain('skeleton');
    expect(missing(cold).length).toBeGreaterThan(0);
  });
});
