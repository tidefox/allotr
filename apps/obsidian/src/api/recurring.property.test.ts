import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  addDays,
  localDate,
  recurringListSchema,
  transactionSchema,
  type LocalDate,
} from '@allotr/shared';
import { runRecurring } from './recurring.ts';
import { startWithTwoUsers, type TwoUsers } from './testing/users.ts';

// Over random schedules, clocks that jump both ways, and repeated and
// concurrent runs of the job: no due date is posted twice, nothing is posted
// before its date, an undone or skipped date is never posted again, and a
// recurring entry that is not logged changes no figure. Made-up figures;
// fast-check prints the seed of any failure.

const start = localDate('2026-03-01');
const eur = (amountMinor: number) => ({ amountMinor, currency: 'EUR' });
const noon = (day: LocalDate) => new Date(`${day}T12:00:00Z`);

const scheduleArb = fc.record({
  unit: fc.constantFrom('week', 'month', 'year'),
  every: fc.integer({ min: 1, max: 3 }),
  first: fc.integer({ min: 0, max: 40 }),
});

const templateArb = fc.record({
  income: fc.boolean(),
  mode: fc.constantFrom('auto', 'auto', 'remind'),
  schedule: scheduleArb,
  amount: fc.constantFrom(1000, 2500),
});

const stepArb = fc.oneof(
  { weight: 4, arbitrary: fc.record({ run: fc.integer({ min: 1, max: 3 }) }) },
  {
    weight: 4,
    arbitrary: fc.record({ jump: fc.integer({ min: -30, max: 90 }) }),
  },
  { weight: 2, arbitrary: fc.record({ undo: fc.nat(20) }) },
  { weight: 2, arbitrary: fc.record({ skip: fc.nat(5) }) },
  { weight: 1, arbitrary: fc.record({ reopen: fc.nat(5) }) },
  { weight: 1, arbitrary: fc.record({ reschedule: scheduleArb }) },
);

async function world(now: () => Date) {
  const h = await startWithTwoUsers({ now });
  const post = async (path: string, body?: object) => {
    const got = await h.alice.post(path, body);
    expect(got.status, JSON.stringify(got.body)).toBeLessThan(300);
    return got.body as { id: string };
  };
  await h.alice.patch('/v1/settings/ledger', {
    defaultCurrency: 'EUR',
    paydayRule: 'manual',
    paydayOverride: '2026-04-10',
  });
  const account = async (name: string, budgetGroup: 'on' | 'off') =>
    (
      await post('/v1/accounts', {
        name,
        currency: 'EUR',
        budgetGroup,
        openingBalance: eur(1_000_000),
      })
    ).id;
  const everyday = await account('Everyday', 'on');
  const savings = await account('Savings jar', 'off');
  const { categories } = (await h.alice.get('/v1/categories')).body as {
    categories: { id: string; name: string }[];
  };
  const category = categories.find((c) => c.name === 'Other income')?.id;
  const body = (
    t: { income: boolean; mode: string; amount: number },
    schedule: { unit: string; every: number; first: number },
  ) => ({
    ...(t.income
      ? { kind: 'income', accountId: everyday, categoryId: category }
      : { kind: 'transfer', fromAccountId: everyday, toAccountId: savings }),
    mode: t.mode,
    amount: eur(t.amount),
    schedule: {
      unit: schedule.unit,
      every: schedule.every,
      first: addDays(start, schedule.first),
    },
  });
  return { h, post, body };
}

const list = async (h: TwoUsers) =>
  recurringListSchema.parse((await h.alice.get('/v1/recurring')).body)
    .recurring;

async function ledger(h: TwoUsers) {
  const got = await h.alice.get('/v1/transactions?limit=200');
  return (got.body as { transactions: unknown[] }).transactions.map((t) =>
    transactionSchema.parse(t),
  );
}

// So that a run which never posts cannot pass unnoticed.
const seen = { posted: 0, undone: 0, skipped: 0 };

describe('auto-posting', () => {
  it('posts each due date at most once, never early or after undo or skip', async () => {
    await fc.assert(
      fc.property(
        fc.array(templateArb, { minLength: 1, maxLength: 3 }),
        fc.array(stepArb, { minLength: 4, maxLength: 16 }),
        async (templates, steps) => {
          let today = start;
          const { h, post, body } = await world(() => noon(today));
          try {
            const ids: string[] = [];
            for (const t of templates) {
              ids.push((await post('/v1/recurring', body(t, t.schedule))).id);
            }
            // `recurring|due` of every entry the job recorded.
            const posted = new Set<string>();
            // Dates the user undid or skipped.
            const closed = new Set<string>();
            const run = async (times: number) => {
              const before = new Set((await ledger(h)).map((t) => t.id));
              await Promise.all(
                Array.from({ length: times }, () =>
                  runRecurring(h.db, noon(today)),
                ),
              );
              for (const entry of await ledger(h)) {
                if (before.has(entry.id)) continue;
                const made = entry.recurring;
                expect(made?.auto).toBe(true);
                if (made === undefined) continue;
                const key = `${made.id}|${made.dueOn}`;
                expect(made.dueOn <= today, key).toBe(true);
                expect(entry.occurredOn).toBe(made.dueOn);
                expect(posted.has(key), `twice: ${key}`).toBe(false);
                expect(closed.has(key), `again: ${key}`).toBe(false);
                posted.add(key);
                seen.posted += 1;
              }
            };
            for (const step of steps) {
              if ('run' in step) await run(step.run);
              else if ('jump' in step) today = addDays(today, step.jump);
              else if ('undo' in step) {
                const standing = (await ledger(h)).filter(
                  (t) => t.recurring !== undefined && t.reversedById === null,
                );
                const entry = standing[step.undo % (standing.length || 1)];
                if (entry?.recurring === undefined) continue;
                await post(`/v1/transactions/${entry.id}/reverse`, {});
                closed.add(`${entry.recurring.id}|${entry.recurring.dueOn}`);
                seen.undone += 1;
              } else if ('reschedule' in step) {
                const { first, ...rhythm } = step.reschedule;
                await h.alice.patch(`/v1/recurring/${ids[0] ?? ''}`, {
                  schedule: { ...rhythm, first: addDays(today, first) },
                });
              } else {
                const open = (await list(h)).flatMap((r) =>
                  r.open.map((o) => ({ id: r.id, dueOn: o.dueOn })),
                );
                const skipped = (await list(h)).flatMap((r) =>
                  r.handled
                    .filter((d) => d.outcome === 'skipped')
                    .map((d) => ({ id: r.id, dueOn: d.dueOn })),
                );
                if ('skip' in step) {
                  const date = open[step.skip % (open.length || 1)];
                  if (date === undefined) continue;
                  await post(
                    `/v1/recurring/${date.id}/dates/${date.dueOn}/skip`,
                  );
                  closed.add(`${date.id}|${date.dueOn}`);
                  seen.skipped += 1;
                } else {
                  const date = skipped[step.reopen % (skipped.length || 1)];
                  if (date === undefined) continue;
                  await h.alice.delete(
                    `/v1/recurring/${date.id}/dates/${date.dueOn}`,
                  );
                }
              }
            }
            await run(3);
            await run(1);
            // Every entry the job recorded has a key of its own.
            const keys = (await ledger(h)).flatMap((t) =>
              t.recurring === undefined || t.reversedById !== null
                ? []
                : [`${t.recurring.id}|${t.recurring.dueOn}`],
            );
            expect(new Set(keys).size).toBe(keys.length);
          } finally {
            await h.close();
          }
        },
      ),
      { numRuns: 60 },
    );
    expect(seen.posted).toBeGreaterThan(20);
    expect(seen.undone).toBeGreaterThan(0);
    expect(seen.skipped).toBeGreaterThan(0);
  }, 120_000);
});

describe('a recurring entry not yet logged', () => {
  it('changes no figure at all', async () => {
    await fc.assert(
      fc.property(
        fc.array(templateArb, { minLength: 1, maxLength: 4 }),
        fc.integer({ min: 0, max: 80 }),
        async (templates, later) => {
          let today = start;
          const { h, post, body } = await world(() => noon(today));
          try {
            const figures = async () => {
              const day = addDays(start, later);
              const paths = [
                '/v1/today',
                '/v1/accounts',
                '/v1/budgets',
                '/v1/cycles',
                `/v1/cycles/${start}/days`,
                `/v1/reports/calendar?view=month&from=${day.slice(0, 8)}01&to=${day.slice(0, 8)}28`,
                '/v1/reports/categories',
                '/v1/insights/net-worth',
                '/v1/bills',
                '/v1/transactions?limit=200',
              ];
              return Promise.all(
                paths.map(async (path) => {
                  const got = await h.alice.get(path);
                  expect(got.status, path).toBe(200);
                  return got.body;
                }),
              );
            };
            today = addDays(start, later);
            const without = await figures();
            today = start;
            for (const t of templates) {
              await post(
                '/v1/recurring',
                body({ ...t, mode: 'remind' }, t.schedule),
              );
            }
            today = addDays(start, later);
            await runRecurring(h.db, noon(today));
            expect(await figures()).toEqual(without);
          } finally {
            await h.close();
          }
        },
      ),
      { numRuns: 25 },
    );
  }, 120_000);
});
