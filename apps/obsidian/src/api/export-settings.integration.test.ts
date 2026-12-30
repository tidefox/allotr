import { bundleSchema, PALETTE_THEMES } from '@allotr/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startWithTwoUsers, type TwoUsers } from './testing/users.ts';

// Goals, every ledger setting and the look of the app in the export and
// import bundle: it is the vault backup and what devices exchange, so what it
// leaves out is lost. The clock is 20 March 2026. Names and amounts are made
// up.

type Named = { id: string; name: string };
type Goal = Named & Record<string, unknown>;

const usd = (amountMinor: number) => ({ amountMinor, currency: 'USD' });
let h: TwoUsers;
let untouched: unknown;
let exported: unknown;

const dark = PALETTE_THEMES.find((t) => t.scheme === 'dark');

async function goals(client: TwoUsers['alice']) {
  const { body } = await client.get('/v1/goals?includeArchived=true');
  return (body as { goals: Goal[] }).goals.map((goal) => ({
    name: goal.name,
    target: goal.target,
    targetOn: goal.targetOn,
    archived: goal.archived,
    saved: goal.saved,
    onPool: goal.poolId !== null,
  }));
}

beforeAll(async () => {
  h = await startWithTwoUsers({ now: () => new Date('2026-03-20T12:00:00Z') });
  const a = h.alice;
  const ok = async (r: Promise<{ status: number; body: unknown }>) => {
    const response = await r;
    expect(response.status, JSON.stringify(response.body)).toBeLessThan(300);
    return response.body as Record<string, unknown>;
  };
  untouched = (await a.get('/v1/export?format=json')).body;

  const open = async (name: string, budgetGroup: string) =>
    (
      await ok(
        a.post('/v1/accounts', {
          name,
          currency: 'USD',
          budgetGroup,
          openingBalance: usd(50_000),
        }),
      )
    ).id as string;
  const jar = await open('Jar', 'off');
  const vault = await open('Vault', 'off');
  const pools = (await a.get('/v1/pools')).body as { pools: Named[] };
  const savings = pools.pools.find((p) => p.name === 'Savings')?.id;
  await ok(
    a.post('/v1/goals', {
      name: 'Bike',
      accountId: jar,
      target: usd(90_000),
      targetOn: '2026-12-01',
    }),
  );
  await ok(
    a.post('/v1/goals', {
      name: 'Rainy day',
      poolId: savings,
      target: usd(300_000),
    }),
  );
  const old = await ok(
    a.post('/v1/goals', { name: 'Tent', accountId: vault, target: usd(9_000) }),
  );
  await ok(a.patch(`/v1/goals/${old.id as string}`, { archived: true }));
  // Its account is no longer savings; the goal stays, and must come back.
  const main = (await a.get('/v1/pools')).body as { pools: Named[] };
  await ok(
    a.put(`/v1/accounts/${jar}/pool`, {
      poolId: main.pools.find((p) => p.name === 'Budget')?.id,
      effectiveOn: '2026-03-20',
    }),
  );
  await ok(
    a.patch('/v1/settings/ledger', {
      defaultCurrency: 'USD',
      payYourselfFirst: { kind: 'percent', basisPoints: 1_000 },
      emergencyMonths: 9,
      entryTimes: 'optional',
      reportPeriod: 'month',
      categoryCards: 'all',
    }),
  );
  const theme = await ok(
    a.post('/v1/settings/themes', {
      name: 'My dark',
      scheme: 'dark',
      palette: dark?.palette,
    }),
  );
  await ok(a.put('/v1/settings/appearance', { mode: 'dark', dark: theme.id }));
  exported = (await a.get('/v1/export?format=json')).body;
});

afterAll(async () => {
  await h.close();
});

describe('a ledger that uses none of it', () => {
  it('exports without the fields, so an earlier build still reads it', () => {
    const bundle = untouched as { settings: object };
    for (const key of ['goals', 'appearance', 'themes'])
      expect(bundle).not.toHaveProperty(key);
    for (const key of [
      'payYourselfFirst',
      'emergencyMonths',
      'entryTimes',
      'reportPeriod',
      'categoryCards',
    ])
      expect(bundle.settings).not.toHaveProperty(key);
  });
});

describe('importing it on an empty ledger', () => {
  it('brings back goals, settings, themes and the appearance', async () => {
    bundleSchema.parse(exported);
    const imported = await h.bob.post('/v1/import', exported);
    expect(imported.status, JSON.stringify(imported.body)).toBe(201);
    expect(imported.body).toMatchObject({ goals: 3 });
    expect(await goals(h.bob)).toEqual(await goals(h.alice));
    expect(await goals(h.bob)).toHaveLength(3);
    for (const path of [
      '/v1/settings/ledger',
      '/v1/settings/appearance',
      '/v1/settings/themes',
    ]) {
      const [mine, theirs] = [await h.alice.get(path), await h.bob.get(path)];
      expect(theirs.status).toBe(200);
      expect(theirs.body).toEqual(mine.body);
    }
  });
});
