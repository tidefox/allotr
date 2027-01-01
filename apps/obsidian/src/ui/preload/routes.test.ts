import { QueryObserver } from '@tanstack/react-query';
import { createMemoryHistory } from '@tanstack/react-router';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { startWithTwoUsers, type TwoUsers } from '../../api/testing/users.ts';
import { budgetsQuery } from '@/lib/budgets';
import { setApiTransport } from '@/lib/embed';
import { createQueryClient } from '@/lib/query-client';
import { createAppRouter } from '../router.tsx';
import { createLoad } from './load.ts';
import { budgetPlan } from './plans.ts';

// What the routes read ahead, and when, against the API itself.

let h: TwoUsers;
let asked: string[] = [];
let hold: ((path: string) => Promise<void> | undefined) | undefined;

beforeAll(async () => {
  // The browser's router, which follows redirects, wants a window.
  vi.stubGlobal('window', globalThis);
  h = await startWithTwoUsers();
  setApiTransport(async (input, init) => {
    const url = input as string;
    asked.push(url);
    await hold?.(url);
    const headers = new Headers(init?.headers);
    headers.set('x-test-user', 'alice');
    return h.app.request(url, { ...init, headers });
  });
});

beforeEach(() => {
  asked = [];
  hold = undefined;
});

afterAll(async () => {
  vi.unstubAllGlobals();
  setApiTransport(undefined);
  await h.close();
});

function app(url = '/accounts') {
  const client = createQueryClient();
  const router = createAppRouter(
    client,
    createMemoryHistory({ initialEntries: [url] }),
  );
  // Without a document the router would take itself for a server's.
  router.update({ ...router.options, isServer: false });
  return { client, router };
}

describe('preloading a navigation item', () => {
  it.each([
    ['/budget', '/v1/budgets'],
    ['/reports', '/v1/reports/categories'],
    ['/settings', '/v1/rates'],
    ['/transactions', '/v1/transactions?'],
    ['/accounts', '/v1/pools'],
  ] as const)('reads what %s shows', async (to, request) => {
    const { router } = app('/settings/app');
    await router.load();
    await router.preloadRoute({ to });
    await vi.waitFor(() => {
      expect(asked.some((url) => url.startsWith(request))).toBe(true);
    });
  });
});

describe('opening a screen', () => {
  it('leaves the reading to the screen, so nothing is waited for', async () => {
    const { client, router } = app();
    await router.load();
    await router.navigate({ to: '/budget/$sub', params: { sub: 'budgets' } });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(client.getQueryData(budgetsQuery.queryKey)).toBeUndefined();
  });

  it('asks for setup without waiting for the session', async () => {
    let answer: () => void = () => undefined;
    hold = (url) =>
      url === '/v1/session'
        ? new Promise((resolve) => {
            answer = resolve;
          })
        : undefined;
    const { router } = app('/');
    const loading = router.load();
    await vi.waitFor(() => {
      expect(asked).toContain('/v1/settings/setup');
    });
    answer();
    await loading;
  });

  it('still takes a new user to setup, asking once for each', async () => {
    const { router } = app('/');
    await router.load();
    expect(router.state.location.pathname).toBe('/setup');
    expect(asked.filter((url) => url === '/v1/session')).toHaveLength(1);
  });
});

describe('a write', () => {
  it('reads again what is shown, and nothing that was only read ahead', async () => {
    const client = createQueryClient();
    await budgetPlan(
      createLoad(client, () => Promise.resolve()),
      'budgets',
    );
    const shown = new QueryObserver(client, budgetsQuery);
    const hide = shown.subscribe(() => undefined);
    asked = [];
    await client.invalidateQueries();
    expect(asked).toEqual(['/v1/budgets']);
    hide();
  });
});
