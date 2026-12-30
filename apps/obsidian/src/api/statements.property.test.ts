import {
  addDays,
  localDate,
  statementPreviewSchema,
  statementResultSchema,
  transactionSchema,
} from '@allotr/shared';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  base64,
  csvColumns,
  csvFile,
  ofxFile,
  type Line,
} from './testing/statements.ts';
import { startWithTwoUsers } from './testing/users.ts';

// Over random statements: a file imported twice adds what it adds once; two
// overlapping files, in either order, add what their union does; the balance
// moves by the sum of the rows added; and undoing the imports restores every
// figure. Some rows were logged by hand before, each with an amount no other
// row has: with several equal amounts days apart, which row takes a hand
// entry can depend on which file came first. Made-up figures.

const start = localDate('2026-03-01');
const eur = (amountMinor: number) => ({ amountMinor, currency: 'EUR' });
const now = () => new Date('2026-03-31T12:00:00Z');

const rowArb = fc.record({
  day: fc.integer({ min: 0, max: 12 }),
  amount: fc.constantFrom(-500, -250, 300),
  text: fc.constantFrom('Cafe', 'Kiosk', 'Stall'),
});
const handArb = fc.record({
  day: fc.integer({ min: 0, max: 12 }),
  off: fc.integer({ min: -4, max: 4 }),
});

// A period of the account: whole days from `from`, and on the last day only
// what had happened when it was downloaded.
const statementArb = fc.record({
  rows: fc.array(rowArb, { minLength: 1, maxLength: 10 }),
  hand: fc.array(handArb, { maxLength: 3 }),
  a: fc.nat(10),
  b: fc.nat(10),
  ids: fc.boolean(),
  // Which rows the second download words or numbers otherwise.
  reworded: fc.array(fc.boolean(), { minLength: 1, maxLength: 13 }),
});

type Statement = {
  rows: { day: number; amount: number; text: string }[];
  hand: { day: number; off: number }[];
  a: number;
  b: number;
  ids: boolean;
  reworded: boolean[];
};

function files(statement: Statement) {
  const { rows, hand, ids } = statement;
  const day = (n: number) => addDays(start, n);
  const all = [...rows]
    .sort((x, y) => x.day - y.day)
    .map(
      (r, i): Line =>
        [
          day(r.day),
          r.amount,
          r.text,
          ...(ids ? [`ID${String(i)}`] : []),
        ] as unknown as Line,
    );
  const logged = hand.map((h, i) => ({
    line: [
      day(h.day),
      -1000 - i,
      `Logged ${String(i)}`,
      ...(ids ? [`H${String(i)}`] : []),
    ] as unknown as Line,
    on: day(Math.max(0, h.day + h.off)),
    amount: 1000 + i,
  }));
  const union = [...all, ...logged.map((l) => l.line)].sort((x, y) =>
    x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0,
  );
  // The first file ends at any row; the second starts at a day's beginning.
  const end = 1 + (statement.a % union.length);
  let from = statement.b % Math.min(end + 1, union.length);
  while (from > 0 && union[from - 1]?.[0] === union[from]?.[0]) from -= 1;
  const write = (lines: Line[]) => (ids ? ofxFile(lines) : csvFile(lines));
  // The bank changes the text, or with ids the id, of some rows.
  const { reworded } = statement;
  const otherwise = (lines: Line[]): Line[] =>
    lines.map((line, i): Line => {
      const [date, minor, text, id] = line;
      if (reworded[i % reworded.length] !== true) return line;
      return id === undefined
        ? [date, minor, `${text} posted`]
        : [date, minor, text, `N${id}`];
    });
  return {
    later: write(otherwise(union.slice(from))),
    union: write(union),
    first: write(union.slice(0, end)),
    second: write(union.slice(from)),
    covers: from <= end,
    logged,
  };
}

async function world(logged: ReturnType<typeof files>['logged']) {
  const h = await startWithTwoUsers({ now });
  const post = async (path: string, body: object) => {
    const got = await h.alice.post(path, body);
    expect(got.status, JSON.stringify(got.body)).toBeLessThan(300);
    return got.body;
  };
  await h.alice.patch('/v1/settings/ledger', {
    timeZone: 'UTC',
    defaultCurrency: 'EUR',
  });
  const account = (
    (await post('/v1/accounts', {
      name: 'Everyday',
      currency: 'EUR',
      openingBalance: eur(100_000),
      openedOn: '2026-03-01',
    })) as { id: string }
  ).id;
  const { categories } = (await h.alice.get('/v1/categories')).body as {
    categories: { id: string; name: string }[];
  };
  const id = (name: string) => categories.find((c) => c.name === name)?.id;
  for (const entry of logged) {
    await post('/v1/transactions', {
      kind: 'expense',
      accountId: account,
      amount: eur(entry.amount),
      categoryId: id('Food'),
      occurredOn: entry.on,
    });
  }
  const balance = async () =>
    (
      (await h.alice.get(`/v1/accounts/${account}`)).body as {
        balance: { amountMinor: number };
      }
    ).balance.amountMinor;
  const figures = async () => ({
    today: (await h.alice.get('/v1/today')).body,
    balance: await balance(),
  });
  const send = async (file: string) => {
    const body = {
      accountId: account,
      file: base64(file),
      ...(file.startsWith('<') ? {} : { mapping: csvColumns }),
    };
    const review = statementPreviewSchema.parse(
      await post('/v1/statements/preview', body),
    );
    const decisions = review.rows
      .filter((r) => r.action === 'add' && r.categoryId === null)
      .map((r) => ({
        row: r.row,
        categoryId: id(r.amount.amountMinor < 0 ? 'Food' : 'Other income'),
      }));
    const adds = review.rows
      .filter((r) => r.action === 'add')
      .reduce((sum, r) => sum + r.amount.amountMinor, 0);
    const before = await balance();
    const result = statementResultSchema.parse(
      await post('/v1/statements/commit', { ...body, decisions }),
    );
    expect((await balance()) - before).toBe(adds);
    return result;
  };
  const count = async () => {
    const got = await h.alice.get('/v1/transactions?limit=200');
    return (got.body as { transactions: unknown[] }).transactions
      .map((t) => transactionSchema.parse(t))
      .filter((t) => t.reversesId === null && t.reversedById === null).length;
  };
  const state = async () => ({ entries: await count(), ...(await figures()) });
  const undo = async (importId: string | null) => {
    if (importId !== null) {
      await post(`/v1/statements/imports/${importId}/undo`, {});
    }
  };
  return { send, state, figures, undo, close: () => h.close() };
}

describe('statement imports', () => {
  it('add each transaction once, however the files overlap', async () => {
    await fc.assert(
      fc.property(statementArb, async (statement) => {
        const made = files(statement);
        const reach = async (sent: string[]) => {
          const w = await world(made.logged);
          for (const file of sent) await w.send(file);
          const state = await w.state();
          await w.close();
          return { entries: state.entries, balance: state.balance };
        };
        const once = await reach([made.union]);
        expect(await reach([made.union, made.union])).toEqual(once);
        expect(await reach([made.first, made.second, made.union])).toEqual(
          once,
        );
        expect(await reach([made.first, made.later, made.union])).toEqual(once);
        if (made.covers) {
          for (const second of [made.second, made.later]) {
            expect(await reach([made.first, second])).toEqual(once);
            expect(await reach([second, made.first])).toEqual(once);
          }
        }
      }),
      { numRuns: 25 },
    );
  }, 120_000);

  it('are undone without a trace in any figure', async () => {
    await fc.assert(
      fc.property(statementArb, async (statement) => {
        const made = files(statement);
        const w = await world(made.logged);
        const before = await w.figures();
        const first = await w.send(made.first);
        const second = await w.send(made.second);
        await w.undo(second.importId);
        await w.undo(first.importId);
        expect(await w.figures()).toEqual(before);
        await w.close();
      }),
      { numRuns: 25 },
    );
  }, 120_000);
});
