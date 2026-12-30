import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  addDays,
  billMatchListSchema,
  localDate,
  todaySchema,
} from '@allotr/shared';
import { startWithTwoUsers } from './testing/users.ts';

// Over random ledgers: every suggestion is one the linking rules accept, no
// entry or due date is suggested twice, linking one moves available by
// exactly what its due date reserved, and unlinking gives the same figures
// back. Made-up figures; fast-check prints the seed of any failure.

const now = new Date('2026-03-15T12:00:00Z');
const today = localDate('2026-03-15');
const eur = (amountMinor: number) => ({ amountMinor, currency: 'EUR' });

const entryArb = fc.record({
  back: fc.integer({ min: -3, max: 20 }),
  amount: fc.constantFrom(5000, 5200, 20_000, 21_000),
  note: fc.constantFrom('Rent', 'Gym', 'Lunch'),
  category: fc.boolean(),
  otherAccount: fc.boolean(),
  then: fc.constantFrom('keep', 'keep', 'keep', 'undo', 'refund', 'link'),
});

describe('suggested bill payments', () => {
  it('are linkable, unique, and move available by the reserve', async () => {
    await fc.assert(
      fc.property(
        fc.array(entryArb, { minLength: 1, maxLength: 7 }),
        fc.integer({ min: 1, max: 28 }),
        async (entries, dueDay) => {
          const h = await startWithTwoUsers({ now: () => now });
          try {
            const post = async (path: string, body: object) => {
              const got = await h.alice.post(path, body);
              expect(got.status, JSON.stringify(got.body)).toBeLessThan(300);
              return got.body as { id: string };
            };
            await h.alice.patch('/v1/settings/ledger', {
              defaultCurrency: 'EUR',
              paydayRule: 'manual',
              paydayOverride: '2026-04-10',
            });
            const account = async (name: string) =>
              (
                await post('/v1/accounts', {
                  name,
                  currency: 'EUR',
                  openingBalance: eur(1_000_000),
                })
              ).id;
            const everyday = await account('Everyday');
            const other = await account('Other');
            const { categories } = (await h.alice.get('/v1/categories'))
              .body as { categories: { id: string; name: string }[] };
            const id = (name: string) =>
              categories.find((c) => c.name === name)?.id ?? '';
            const housing = id('Bills and subscriptions');
            const rent = await post('/v1/bills', {
              name: 'Rent',
              amount: eur(20_000),
              accountId: everyday,
              categoryId: housing,
              dueDay,
            });
            await post('/v1/bills', {
              name: 'Gym',
              amount: eur(5000),
              accountId: everyday,
              schedule: { unit: 'week', every: 1, first: '2026-03-16' },
            });
            for (const e of entries) {
              const made = await post('/v1/transactions', {
                kind: 'expense',
                accountId: e.otherAccount ? other : everyday,
                amount: eur(e.amount),
                categoryId: e.category ? housing : id('Food'),
                note: e.note,
                occurredOn: addDays(today, -e.back),
              });
              if (e.then === 'undo') {
                await post(`/v1/transactions/${made.id}/reverse`, {});
              }
              if (e.then === 'refund' && e.back >= 0) {
                await post('/v1/refunds', { purchaseId: made.id });
              }
              if (e.then === 'link' && !e.otherAccount) {
                await h.alice.post(`/v1/bills/${rent.id}/payments`, {
                  dueOn: `2026-03-${String(dueDay).padStart(2, '0')}`,
                  transactionId: made.id,
                });
              }
            }
            const figures = async () =>
              todaySchema.parse((await h.alice.get('/v1/today')).body);
            const matches = billMatchListSchema.parse(
              (await h.alice.get('/v1/bills/matches')).body,
            ).matches;
            expect(new Set(matches.map((m) => m.entry.id)).size).toBe(
              matches.length,
            );
            expect(
              new Set(matches.map((m) => `${m.billId}|${m.dueOn}`)).size,
            ).toBe(matches.length);
            for (const match of matches) {
              const before = await figures();
              const reserved =
                before.cycleBills.find(
                  (b) =>
                    b.billId === match.billId &&
                    b.dueOn === match.dueOn &&
                    b.paidOn === null,
                )?.amount.amountMinor ?? 0;
              // The linking rules accept it.
              await post(`/v1/bills/${match.billId}/payments`, {
                dueOn: match.dueOn,
                transactionId: match.entry.id,
              });
              const after = await figures();
              expect(
                after.available.amountMinor - before.available.amountMinor,
              ).toBe(reserved);
              const back = await h.alice.delete(
                `/v1/bills/${match.billId}/payments/${match.dueOn}`,
              );
              expect(back.status).toBe(200);
              const again = await figures();
              expect(again.available).toEqual(before.available);
              expect(again.leftToday).toEqual(before.leftToday);
              expect(again.cycleBills).toEqual(before.cycleBills);
            }
          } finally {
            await h.close();
          }
        },
      ),
      { numRuns: 30 },
    );
  }, 60_000);
});
