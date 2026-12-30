import { money, spellingKey, tidyName, type Money } from '@allotr/shared';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { expense, income, transfer } from '../ledger/build.ts';
import { reverse } from '../ledger/reverse.ts';
import { food, meta } from '../ledger/testing.ts';
import {
  categoryId,
  payeeId,
  transactionId,
  type PayeeId,
  type Transaction,
} from '../ledger/types.ts';
import { topPayees, type CurrencyPayees } from './payees.ts';
import type { LedgerView } from './types.ts';
import { card, cash, chart, day, savings, view, wallet } from './testing.ts';

const usd = (amountMinor: number) => money(amountMinor, 'USD');
const range = { from: day('2026-03-01'), to: day('2026-03-31') };

// Payees by the name a test gives them; spellings of one share an id.
const named = new Map<PayeeId, { id: PayeeId; name: string }>();
function payee(name: string): PayeeId {
  const key = payeeId(spellingKey(name) ?? '');
  if (!named.has(key)) named.set(key, { id: key, name: tidyName(name) });
  return key;
}

function buy(
  name: string | null,
  amountMinor: number,
  on = '2026-03-10',
  account = card,
) {
  return expense(
    chart,
    meta(on, name === null ? {} : { payeeId: payee(name) }),
    {
      accountId: account,
      amount: money(amountMinor, chart.get(account)?.currency ?? 'USD'),
      categoryId: food,
    },
  );
}

const top = (
  ledger: LedgerView,
  within: Parameters<typeof topPayees>[1],
  limit: number,
) => topPayees(ledger, within, limit, named);

// The rows without their ids, which are the names' own keys here.
const listed = (group: CurrencyPayees | undefined) =>
  group?.payees.map((p) => ({
    payee: p.payee,
    count: p.count,
    total: p.total,
  }));

describe('topPayees', () => {
  it('ranks by total, with a count, under the payee name', () => {
    const [group] = top(
      view([
        buy('Corner Cafe', 450),
        buy('corner cafe ', 450, '2026-03-11'),
        buy('Corner Cafe', 300, '2026-03-12'),
        buy('Green Market', 2000),
        buy('Bus', 150),
      ]),
      range,
      10,
    );
    expect(listed(group)).toEqual([
      { payee: 'Green Market', count: 1, total: usd(2000) },
      { payee: 'Corner Cafe', count: 3, total: usd(1200) },
      { payee: 'Bus', count: 1, total: usd(150) },
    ]);
    expect(group?.total).toEqual(usd(3350));
    expect(group?.more).toBe(0);
  });

  it('breaks ties by count, then by name', () => {
    const [group] = top(
      view([
        buy('Beta', 500),
        buy('Alpha', 250),
        buy('Alpha', 250, '2026-03-11'),
        buy('Gamma', 500, '2026-03-12'),
      ]),
      range,
      10,
    );
    expect(group?.payees.map((p) => p.payee)).toEqual([
      'Alpha',
      'Beta',
      'Gamma',
    ]);
  });

  it('cuts at the limit and says how many were left out', () => {
    const [group] = top(
      view([buy('A', 300), buy('B', 200), buy('C', 100)]),
      range,
      2,
    );
    expect(group?.payees.map((p) => p.payee)).toEqual(['A', 'B']);
    expect(group?.more).toBe(1);
  });

  it('counts entries without a payee as unnamed, whatever their note', () => {
    const noted = expense(chart, meta('2026-03-10', { note: 'Withdrawal' }), {
      accountId: card,
      amount: usd(700),
      categoryId: food,
    });
    const [group] = top(
      view([noted, buy(null, 100), buy('Bus', 150)]),
      range,
      10,
    );
    expect(group?.payees.map((p) => p.payee)).toEqual(['Bus']);
    expect(group?.unnamed).toEqual({ count: 2, total: usd(800) });
    expect(group?.total).toEqual(usd(950));
  });

  it('counts a merged payee as the one it was merged into', () => {
    const cafe = payee('Cafe');
    const old = payee('Old cafe');
    const merged = new Map(named);
    merged.set(old, { id: cafe, name: 'Cafe' });
    const [group] = topPayees(
      view([buy('Cafe', 100), buy('Old cafe', 200)]),
      range,
      10,
      merged,
    );
    expect(group?.payees).toEqual([
      { payeeId: cafe, payee: 'Cafe', count: 2, total: usd(300) },
    ]);
  });

  it('leaves out entries dated outside the range', () => {
    const [group] = top(
      view([buy('Bus', 150, '2026-02-28'), buy('Bus', 150, '2026-04-01')]),
      range,
      10,
    );
    expect(group).toBeUndefined();
  });

  it('leaves out transfers and income', () => {
    const moved = transfer(chart, meta('2026-03-10', { note: 'Rent' }), {
      fromId: card,
      toId: savings,
      sent: usd(5000),
    });
    const paid = income(chart, meta('2026-03-10', { payeeId: payee('Acme') }), {
      accountId: card,
      amount: usd(90000),
      categoryId: food,
    });
    expect(top(view([moved, paid]), range, 10)).toEqual([]);
  });

  it('counts a split once, with all its lines', () => {
    const split = expense(
      chart,
      meta('2026-03-10', { payeeId: payee('Green Market') }),
      {
        accountId: card,
        amount: usd(1500),
        lines: [
          { categoryId: food, amount: usd(1000) },
          { categoryId: categoryId('home'), amount: usd(500) },
        ],
      },
    );
    const [group] = top(view([split]), range, 10);
    expect(listed(group)).toEqual([
      { payee: 'Green Market', count: 1, total: usd(1500) },
    ]);
  });

  it('drops an undone entry and its reversal together', () => {
    const bought = buy('Bus', 150);
    const bought2 = buy('Bus', 150, '2026-03-11');
    const ledger: Transaction[] = [bought, bought2];
    const undo = reverse(chart, ledger, bought.id, {
      id: transactionId('undo-1'),
      createdAt: '2026-03-20T12:00:00.000Z',
    });
    const [group] = top(view([...ledger, undo]), range, 10);
    expect(listed(group)).toEqual([
      { payee: 'Bus', count: 1, total: usd(150) },
    ]);
  });

  it('leaves out entries posted by reconciling', () => {
    const adjust = buy('Reconcile', 900);
    const [group] = top(
      view([adjust, buy('Bus', 150)], {
        reconcileAdjustments: new Set([adjust.id]),
      }),
      range,
      10,
    );
    expect(group?.payees.map((p) => p.payee)).toEqual(['Bus']);
  });

  it('keeps each currency on its own, in code order, without converting', () => {
    const groups = top(
      view([
        buy('Cafe', 450),
        buy('Cafe', 900, '2026-03-11', wallet),
        buy('Cafe', 100, '2026-03-12', cash),
      ]),
      range,
      10,
    );
    expect(groups.map((g) => g.currency)).toEqual(['EUR', 'USD']);
    expect(groups[0]?.payees[0]?.total).toEqual(money(900, 'EUR'));
    expect(groups[1]?.payees[0]).toEqual({
      payeeId: payee('Cafe'),
      payee: 'Cafe',
      count: 2,
      total: usd(550),
    });
  });
});

describe('topPayees properties', () => {
  const names = ['Alpha', 'alpha ', 'Beta', 'Gamma', 'Delta', null];
  const entries = fc.array(
    fc.record({
      name: fc.constantFrom(...names),
      amount: fc.integer({ min: 1, max: 1_000_000 }),
      date: fc.integer({ min: 1, max: 28 }),
      euro: fc.boolean(),
    }),
    { maxLength: 40 },
  );
  type Entry = {
    name: string | null;
    amount: number;
    date: number;
    euro: boolean;
  };
  const ledgerOf = (xs: readonly Entry[]) =>
    xs.map((x) =>
      buy(
        x.name,
        x.amount,
        `2026-03-${String(x.date).padStart(2, '0')}`,
        x.euro ? wallet : card,
      ),
    );

  it('is ranked in a total order, each payee once', async () => {
    await fc.assert(
      fc.property(entries, fc.integer({ min: 1, max: 6 }), (xs, limit) => {
        for (const g of top(view(ledgerOf(xs)), range, limit)) {
          expect(g.payees.length).toBeLessThanOrEqual(limit);
          for (let i = 1; i < g.payees.length; i += 1) {
            const a = g.payees[i - 1];
            const b = g.payees[i];
            if (a === undefined || b === undefined) throw new Error('hole');
            expect(
              a.total.amountMinor > b.total.amountMinor ||
                (a.total.amountMinor === b.total.amountMinor &&
                  (a.count > b.count ||
                    // Ties break on the payee key, not the shown spelling.
                    (a.count === b.count &&
                      (spellingKey(a.payee) ?? '') <
                        (spellingKey(b.payee) ?? '')))),
            ).toBe(true);
          }
          expect(new Set(g.payees.map((p) => p.payee.toLowerCase())).size).toBe(
            g.payees.length,
          );
        }
      }),
    );
  });

  it('never lists more than was spent, and nothing is lost', async () => {
    await fc.assert(
      fc.property(entries, fc.integer({ min: 1, max: 6 }), (xs, limit) => {
        const ledger = ledgerOf(xs);
        for (const g of top(view(ledger), range, limit)) {
          const sum = (ms: readonly Money[]) =>
            ms.reduce((s, m) => s + m.amountMinor, 0);
          const listed = sum(g.payees.map((p) => p.total));
          expect(listed).toBeLessThanOrEqual(g.total.amountMinor);
          const everyone = top(view(ledger), range, 1000).find(
            (x) => x.currency === g.currency,
          );
          expect(
            sum((everyone?.payees ?? []).map((p) => p.total)) +
              (everyone?.unnamed?.total.amountMinor ?? 0),
          ).toBe(g.total.amountMinor);
          expect(g.payees.length + g.more).toBe(everyone?.payees.length);
        }
      }),
    );
  });

  it('does not depend on the order of entries', async () => {
    await fc.assert(
      fc.property(entries, (xs) => {
        const ledger = ledgerOf(xs);
        expect(top(view([...ledger].reverse()), range, 10)).toEqual(
          top(view(ledger), range, 10),
        );
      }),
    );
  });
});
