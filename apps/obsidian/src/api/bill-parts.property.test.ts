import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  todaySchema,
  transactionSchema,
  type TransactionView,
} from '@allotr/shared';
import type { TestClient, TestResponse } from './testing/http-client.ts';
import { startWithTwoUsers } from './testing/users.ts';

// Whatever is paid in parts or together, edited, deleted, restored or undone
// (docs/domain.md "Bill parts"), money is counted once: available is the
// balance less what is still reserved. Made-up figures.

const now = new Date('2026-03-15T12:00:00Z');
const eur = (amountMinor: number) => ({ amountMinor, currency: 'EUR' });
const BALANCE = 500_000;
const AMOUNTS = { rent: 138_000, power: 6_400 };
const DUES = { rent: '2026-03-20', power: '2026-03-25' };

const bill = fc.constantFrom('rent' as const, 'power' as const);
const amount = fc.constantFrom(1, 3_000, 6_400, 70_000, 138_000, 150_000);
const which = fc.nat({ max: 7 });
const step = fc.oneof(
  fc.record({
    kind: fc.constant('pay' as const),
    bill,
    amount,
    part: fc.boolean(),
  }),
  fc.record({
    kind: fc.constant('both' as const),
    rent: amount,
    power: amount,
    part: fc.boolean(),
  }),
  fc.record({ kind: fc.constant('delete' as const), which }),
  fc.record({ kind: fc.constant('restore' as const), which }),
  fc.record({ kind: fc.constant('edit' as const), which, amount }),
  fc.record({ kind: fc.constant('revert' as const), which }),
  fc.record({ kind: fc.constant('unpay' as const), bill }),
  fc.record({ kind: fc.constant('settle' as const), bill }),
);

async function world() {
  const h = await startWithTwoUsers({ now: () => now });
  const c = h.alice;
  const ok = async (response: Promise<TestResponse>) => {
    const got = await response;
    expect(got.status, JSON.stringify(got.body)).toBeLessThan(300);
    return got.body as { id: string };
  };
  await ok(
    c.patch('/v1/settings/ledger', {
      defaultCurrency: 'EUR',
      paydayRule: 'manual',
      paydayOverride: '2026-04-10',
    }),
  );
  const account = (
    await ok(
      c.post('/v1/accounts', {
        name: 'Everyday',
        currency: 'EUR',
        openingBalance: eur(BALANCE),
      }),
    )
  ).id;
  const { categories } = (await c.get('/v1/categories')).body as {
    categories: { id: string; kind: string }[];
  };
  const category = categories.find((k) => k.kind === 'expense')?.id ?? '';
  const add = async (name: 'rent' | 'power') =>
    (
      await ok(
        c.post('/v1/bills', {
          name,
          amount: eur(AMOUNTS[name]),
          accountId: account,
          categoryId: category,
          dueDay: Number(DUES[name].slice(8)),
        }),
      )
    ).id;
  const ids = { rent: await add('rent'), power: await add('power') };
  return { h, c, account, category, ids };
}

async function entries(c: TestClient): Promise<TransactionView[]> {
  const { transactions } = (await c.get('/v1/transactions?limit=200')).body as {
    transactions: unknown[];
  };
  return transactions.map((t) => transactionSchema.parse(t));
}

const live = (t: TransactionView) =>
  t.kind === 'expense' && t.reversedById === null;

async function check(c: TestClient, account: string) {
  const today = todaySchema.parse((await c.get('/v1/today')).body);
  const spent = (await entries(c))
    .filter(live)
    .flatMap((t) => t.postings)
    .filter((p) => p.accountId === account)
    .reduce((sum, p) => sum - p.amount.amountMinor, 0);
  const open = today.cycleBills
    .filter((b) => b.paidOn === null && b.skippedOn === null)
    .reduce((sum, b) => sum + b.amount.amountMinor, 0);
  expect(today.available.amountMinor).toBe(BALANCE - spent - open);
  const plan = (await c.get('/v1/payday-plan')).body as {
    bills: { amountMinor: number };
  };
  expect(plan.bills.amountMinor).toBe(
    today.allocation.paidBills.amountMinor + open,
  );
}

describe('parts, combined entries and their undos', () => {
  it('count every amount once, and all undone give every figure back', async () => {
    await fc.assert(
      fc.property(
        fc.array(step, { minLength: 1, maxLength: 8 }),
        async (steps) => {
          const { h, c, account, category, ids } = await world();
          const start = (await c.get('/v1/today')).body;
          const send = async (response: Promise<TestResponse>) => {
            const got = await response;
            expect(got.status, JSON.stringify(got.body)).toBeLessThan(500);
          };
          for (const s of steps) {
            const all = await entries(c);
            const pick = <T>(list: T[], at: number) => list[at % list.length];
            if (s.kind === 'pay') {
              await send(
                c.post(`/v1/bills/${ids[s.bill]}/payments`, {
                  dueOn: DUES[s.bill],
                  paid: eur(s.amount),
                  part: s.part,
                }),
              );
            } else if (s.kind === 'both') {
              await send(
                c.post('/v1/bill-payments', {
                  lines: (['rent', 'power'] as const).map((name) => ({
                    billId: ids[name],
                    dueOn: DUES[name],
                    amount: eur(s[name]),
                    part: s.part,
                  })),
                }),
              );
            } else if (s.kind === 'unpay') {
              await send(
                c.delete(`/v1/bills/${ids[s.bill]}/payments/${DUES[s.bill]}`),
              );
            } else if (s.kind === 'settle') {
              await send(
                c.post(
                  `/v1/bills/${ids[s.bill]}/payments/${DUES[s.bill]}/settle`,
                ),
              );
            } else {
              const from = all.filter((t) =>
                s.kind === 'restore'
                  ? t.kind === 'expense' &&
                    t.reversedById !== null &&
                    t.replacedById === null &&
                    t.restoredById === null
                  : s.kind === 'revert'
                    ? t.replacedById !== null
                    : live(t),
              );
              const target = pick(from, s.which);
              if (target === undefined) continue;
              const url = `/v1/transactions/${target.id}`;
              await send(
                s.kind === 'delete'
                  ? c.post(`${url}/reverse`, {})
                  : s.kind === 'edit'
                    ? c.post(`${url}/edit`, {
                        kind: 'expense',
                        accountId: account,
                        amount: eur(s.amount),
                        categoryId: category,
                      })
                    : c.post(`${url}/${s.kind}`),
              );
            }
            await check(c, account);
          }
          for (const t of (await entries(c)).filter(live)) {
            await send(c.post(`/v1/transactions/${t.id}/reverse`, {}));
          }
          const end = (await c.get('/v1/today')).body;
          expect(end).toEqual(start);
          await h.close();
        },
      ),
      { numRuns: 30 },
    );
  }, 60_000);
});
