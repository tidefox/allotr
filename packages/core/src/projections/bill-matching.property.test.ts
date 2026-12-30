import { addDays, money } from '@allotr/shared';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { categoryId, transactionId } from '../ledger/types.ts';
import {
  dismissalKey,
  matchBillPayments,
  paymentEvidence,
  type OpenDue,
  type PayingEntry,
} from './bill-matching.ts';
import { card, cash, day } from './testing.ts';
import { billId } from './types.ts';

// Whatever the entries and open due dates, no entry and no due date is
// suggested twice, every suggestion has evidence, a dismissed one stays
// away, and the order of the input changes nothing. Made-up figures.

const start = day('2026-03-01');
const dateArb = fc.integer({ min: 0, max: 60 }).map((n) => addDays(start, n));
const nameArb = fc.constantFrom('Rent', 'Gym', 'Water');
const categoryArb = fc.constantFrom(categoryId('a'), categoryId('b'), null);
const accountArb = fc.constantFrom(card, cash);
const amountArb = fc.constantFrom(1000, 1050, 1100, 1101, 2000);

const entriesArb = fc
  .array(
    fc.record({
      on: dateArb,
      note: fc.option(nameArb),
      categoryId: categoryArb,
      account: accountArb,
      amount: amountArb,
    }),
    { maxLength: 8 },
  )
  .map((list): PayingEntry[] =>
    list.map((e, i) => ({
      id: transactionId(`e${String(i)}`),
      on: e.on,
      createdAt: '2026-03-01T00:00:00.000Z',
      note: e.note,
      payee: null,
      categoryId: e.categoryId,
      took: new Map([[e.account, money(e.amount, 'USD')]]),
    })),
  );

const duesArb = fc.uniqueArray(
  fc.record({
    billId: fc.constantFrom(billId('1'), billId('2'), billId('3')),
    dueOn: dateArb,
    name: nameArb,
    accountId: accountArb,
    categoryId: categoryArb,
    amount: amountArb.map((n) => money(n, 'USD')),
    variable: fc.boolean(),
  }),
  { maxLength: 8, selector: (d: OpenDue) => `${d.billId}|${d.dueOn}` },
);

describe('matching bill payments', () => {
  it('never suggests an entry or a due date twice', async () => {
    await fc.assert(
      fc.property(entriesArb, duesArb, (entries, dues) => {
        const matches = matchBillPayments(entries, dues);
        expect(new Set(matches.map((m) => m.entryId)).size).toBe(
          matches.length,
        );
        expect(new Set(matches.map((m) => `${m.billId}|${m.dueOn}`)).size).toBe(
          matches.length,
        );
        for (const m of matches) {
          const entry = entries.find((e) => e.id === m.entryId);
          const due = dues.find(
            (d) => d.billId === m.billId && d.dueOn === m.dueOn,
          );
          expect(entry).toBeDefined();
          expect(due).toBeDefined();
          if (entry !== undefined && due !== undefined) {
            expect(paymentEvidence(entry, due)).not.toBeNull();
          }
        }
        expect(
          matchBillPayments([...entries].reverse(), [...dues].reverse()),
        ).toEqual(matches);
      }),
    );
  });

  it('never brings a dismissed suggestion back', async () => {
    await fc.assert(
      fc.property(entriesArb, duesArb, (entries, dues) => {
        const dismissed = new Set<string>();
        for (;;) {
          const [next] = matchBillPayments(entries, dues, dismissed);
          if (next === undefined) break;
          expect(dismissed.has(dismissalKey(next))).toBe(false);
          dismissed.add(dismissalKey(next));
        }
      }),
    );
  });
});
