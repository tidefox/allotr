import {
  billSchema,
  statementImportListSchema,
  statementPreviewSchema,
  statementResultSchema,
  statementUndoSchema,
  transactionSchema,
  type StatementDecision,
  type StatementPreview,
} from '@allotr/shared';
import { undoStatementImport } from '@allotr/store';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runRecurring } from './recurring.ts';
import type { TestResponse } from './testing/http-client.ts';
import {
  base64,
  csvColumns,
  csvFile,
  ofxFile,
  type Line,
} from './testing/statements.ts';
import { createTestApp } from './testing/app.ts';
import { createClient } from './testing/http-client.ts';
import { startWithTwoUsers, type TwoUsers } from './testing/users.ts';

// Importing bank statements (docs/domain.md "Statement import"). The clock
// stands on 31 March 2026 (UTC). Everyday opens on 1 March with a made-up
// 1,000.00 and Rainy day with 500.00.

const now = () => new Date('2026-03-31T12:00:00Z');
const eur = (amountMinor: number) => ({ amountMinor, currency: 'EUR' });

let h: TwoUsers;
let everyday: string;
let rainy: string;
let food: string;
let other: string;
let paycheck: string;

async function ok(response: Promise<TestResponse>): Promise<TestResponse> {
  const got = await response;
  expect(got.status, JSON.stringify(got.body)).toBeLessThan(300);
  return got;
}
const code = (response: TestResponse) =>
  (response.body as { code?: string }).code;

async function account(name: string, balance: number): Promise<string> {
  const made = await ok(
    h.alice.post('/v1/accounts', {
      name,
      currency: 'EUR',
      openingBalance: eur(balance),
      openedOn: '2026-03-01',
    }),
  );
  return (made.body as { id: string }).id;
}

async function setUp() {
  h = await startWithTwoUsers({ now });
  await ok(
    h.alice.patch('/v1/settings/ledger', {
      timeZone: 'UTC',
      defaultCurrency: 'EUR',
    }),
  );
  everyday = await account('Everyday', 100_000);
  rainy = await account('Rainy day', 50_000);
  const list = await ok(h.alice.get('/v1/categories'));
  const categories = (
    list.body as { categories: { id: string; name: string }[] }
  ).categories;
  const named = (name: string) =>
    categories.find((c) => c.name === name)?.id ?? '';
  food = named('Food');
  other = named('Other income');
  paycheck = named('Paycheck');
}
beforeEach(setUp);
afterEach(() => h.close());

type Choices = Readonly<{
  accountId?: string;
  decisions?: StatementDecision[];
}>;

const request = (text: string, choices: Choices = {}) => ({
  accountId: choices.accountId ?? everyday,
  file: base64(text),
  ...(text.startsWith('<') ? {} : { mapping: csvColumns }),
  ...(choices.decisions === undefined ? {} : { decisions: choices.decisions }),
});

async function preview(
  text: string,
  choices?: Choices,
): Promise<StatementPreview> {
  const got = await ok(
    h.alice.post('/v1/statements/preview', request(text, choices)),
  );
  return statementPreviewSchema.parse(got.body);
}

const commit = (text: string, choices?: Choices) =>
  h.alice.post('/v1/statements/commit', request(text, choices));

/** Imports, giving every row without a category one that fits its sign. */
async function importFile(text: string, choices: Choices = {}) {
  const review = await preview(text, choices);
  const decisions = new Map(choices.decisions?.map((d) => [d.row, d]) ?? []);
  for (const row of review.rows) {
    if (
      row.action === 'add' &&
      row.categoryId === null &&
      row.transferAccountId === null
    ) {
      decisions.set(row.row, {
        ...decisions.get(row.row),
        row: row.row,
        categoryId: row.amount.amountMinor < 0 ? food : other,
      });
    }
  }
  const got = await ok(
    commit(text, { ...choices, decisions: [...decisions.values()] }),
  );
  return statementResultSchema.parse(got.body);
}

async function balance(id = everyday): Promise<number> {
  const got = await ok(h.alice.get(`/v1/accounts/${id}`));
  return (got.body as { balance: { amountMinor: number } }).balance.amountMinor;
}

async function entries(accountId = everyday) {
  const got = await ok(
    h.alice.get(`/v1/transactions?limit=200&accountId=${accountId}`),
  );
  return (got.body as { transactions: unknown[] }).transactions
    .map((t) => transactionSchema.parse(t))
    .filter((t) => t.reversesId === null && t.reversedById === null)
    .filter((t) => t.kind !== 'opening');
}

const states = (review: StatementPreview) =>
  review.rows.map((r) => [r.status, r.action, r.reason]);

async function spend(
  amountMinor: number,
  occurredOn: string,
  over: Record<string, unknown> = {},
) {
  const got = await ok(
    h.alice.post('/v1/transactions', {
      kind: 'expense',
      accountId: everyday,
      amount: eur(amountMinor),
      categoryId: food,
      occurredOn,
      ...over,
    }),
  );
  return transactionSchema.parse(got.body);
}

const lines: Line[] = [
  ['2026-03-05', -450, 'Corner cafe'],
  ['2026-03-05', -450, 'Corner cafe'],
  ['2026-03-09', 2_000, 'Sold a lamp'],
];

describe('reading and confirming', () => {
  it('asks to confirm the columns, then remembers them', async () => {
    const body = { accountId: everyday, file: base64(csvFile(lines)) };
    const first = statementPreviewSchema.parse(
      (await ok(h.alice.post('/v1/statements/preview', body))).body,
    );
    expect(first.questions).toEqual(['columns']);
    expect(first.csv?.mapping).toEqual(csvColumns);
    expect(first.csv?.samples[0]).toEqual([
      '2026-03-05',
      'Corner cafe',
      '-4.50',
    ]);
    const refused = await h.alice.post('/v1/statements/commit', body);
    expect([refused.status, code(refused)]).toEqual([
      400,
      'statement_unanswered',
    ]);
    await importFile(csvFile(lines));
    const again = statementPreviewSchema.parse(
      (await ok(h.alice.post('/v1/statements/preview', body))).body,
    );
    expect(again.questions).toEqual([]);
    expect(again.csv?.remembered).toBe(true);
  });

  it('writes nothing until every new row has a category', async () => {
    const got = await commit(csvFile(lines));
    expect([got.status, code(got)]).toEqual([400, 'statement_category_needed']);
    expect(await entries()).toEqual([]);
  });

  it('records the rows, the description as the note, and no payee', async () => {
    const review = await preview(csvFile(lines));
    expect(review.counts).toEqual({
      new: 3,
      logged: 0,
      leftOut: 0,
      toAdd: 3,
      uncategorised: 3,
    });
    const result = await importFile(csvFile(lines));
    expect(result.added).toBe(3);
    expect(await balance()).toBe(100_000 - 900 + 2_000);
    const made = await entries();
    expect(made.map((t) => [t.note, t.source, t.payee])).toEqual(
      expect.arrayContaining([['Corner cafe', 'import', null]]),
    );
  });

  it('adds nothing the second time, and a repeated confirm adds nothing', async () => {
    await importFile(csvFile(lines));
    const review = await preview(csvFile(lines));
    expect(states(review)).toEqual([
      ['logged', 'same', null],
      ['logged', 'same', null],
      ['logged', 'same', null],
    ]);
    expect(review.rows.every((r) => r.certain && !r.includable)).toBe(true);
    const again = await importFile(csvFile(lines), {
      decisions: [{ row: 0, action: 'add', categoryId: food }],
    });
    expect(again).toEqual({ importId: null, added: 0, matched: 0 });
    expect(await entries()).toHaveLength(3);
  });

  it('suggests the category of an earlier note, never a paycheck', async () => {
    await spend(100, '2026-03-02', { note: 'Corner cafe' });
    await ok(
      h.alice.post('/v1/transactions', {
        kind: 'income',
        accountId: everyday,
        amount: eur(5_000),
        categoryId: paycheck,
        note: 'Acme pay',
        occurredOn: '2026-03-02',
      }),
    );
    const review = await preview(
      csvFile([
        ['2026-03-12', -450, 'Corner cafe'],
        ['2026-03-13', 5_100, 'Acme pay'],
      ]),
    );
    expect(review.rows.map((r) => r.categoryId)).toEqual([food, null]);
    const chosen = await preview(csvFile([['2026-03-13', 5_100, 'Acme pay']]), {
      decisions: [{ row: 0, categoryId: paycheck }],
    });
    expect(chosen.rows[0]?.startsCycle).toBe(true);
  });
});

describe('entries already there', () => {
  it('takes a hand entry a few days off as the same, and remembers it', async () => {
    const hand = await spend(450, '2026-03-03', { note: 'coffee' });
    const file = csvFile([['2026-03-05', -450, 'Corner cafe']]);
    const review = await preview(file);
    expect(states(review)).toEqual([['logged', 'same', null]]);
    expect(review.rows[0]).toMatchObject({
      certain: false,
      entry: { id: hand.id },
    });
    expect(await importFile(file)).toMatchObject({ added: 0, matched: 1 });
    expect((await preview(file)).rows[0]?.certain).toBe(true);
    expect(await entries()).toHaveLength(1);
  });

  it('adds it when the user says it is a different one', async () => {
    await spend(450, '2026-03-05');
    const file = csvFile([['2026-03-05', -450, 'Corner cafe']]);
    await importFile(file, { decisions: [{ row: 0, action: 'add' }] });
    expect(await entries()).toHaveLength(2);
    expect((await preview(file)).rows[0]?.certain).toBe(true);
  });

  it('counts a transfer, a split and a refund that did the same', async () => {
    await ok(
      h.alice.post('/v1/transactions', {
        kind: 'transfer',
        fromAccountId: everyday,
        toAccountId: rainy,
        sent: eur(10_000),
        occurredOn: '2026-03-04',
      }),
    );
    const bought = await spend(3_000, '2026-03-06');
    await ok(
      h.alice.post('/v1/ious', {
        direction: 'owed-to-me',
        accountId: everyday,
        people: [{ person: 'Robin', amount: eur(2_000) }],
        ownShare: { amount: eur(1_000), categoryId: food },
        occurredOn: '2026-03-07',
      }),
    );
    await ok(
      h.alice.post('/v1/refunds', {
        purchaseId: bought.id,
        accountId: everyday,
        amount: eur(500),
        occurredOn: '2026-03-08',
      }),
    );
    const review = await preview(
      csvFile([
        ['2026-03-04', -10_000, 'To savings'],
        ['2026-03-06', -3_000, 'Market'],
        ['2026-03-07', -3_000, 'Dinner'],
        ['2026-03-08', 500, 'Market refund'],
      ]),
    );
    expect(review.rows.map((r) => r.status)).toEqual([
      'logged',
      'logged',
      'logged',
      'logged',
    ]);
  });

  it('counts an auto-posted repeating entry', async () => {
    await ok(
      h.alice.post('/v1/recurring', {
        kind: 'income',
        accountId: everyday,
        amount: eur(1_500),
        categoryId: other,
        mode: 'auto',
        schedule: { unit: 'month', every: 1, first: '2026-03-31' },
      }),
    );
    await runRecurring(h.db, now());
    const review = await preview(csvFile([['2026-03-30', 1_500, 'Interest']]));
    expect(review.rows[0]?.status).toBe('logged');
  });

  it('suggests a bill for what it brings in, and links nothing', async () => {
    const made = await ok(
      h.alice.post('/v1/bills', {
        name: 'Phone',
        accountId: everyday,
        amount: eur(2_500),
        categoryId: food,
        dueDay: 31,
      }),
    );
    const bill = billSchema.parse(made.body);
    await importFile(csvFile([['2026-03-30', -2_500, 'Phone']]));
    const matches = await ok(h.alice.get('/v1/bills/matches'));
    expect(JSON.stringify(matches.body)).toContain(bill.id);
    expect((await entries())[0]?.billDueOn).toBeUndefined();
  });
});

describe('a later download that words or numbers a row otherwise', () => {
  const first = csvFile([
    ['2026-03-10', -5_000, 'PENDING SHOP'],
    ['2026-03-12', -700, 'CAFE 1'],
  ]);
  const second = csvFile([
    ['2026-03-10', -5_000, 'Shop Ltd'],
    ['2026-03-12', -700, 'Cafe One'],
  ]);

  it('finds the rows again, and knows both wordings from then on', async () => {
    await importFile(first);
    const review = await preview(second);
    expect(states(review)).toEqual([
      ['logged', 'same', null],
      ['logged', 'same', null],
    ]);
    expect(review.rows.map((r) => [r.certain, r.changed])).toEqual([
      [false, true],
      [false, true],
    ]);
    expect(await importFile(second)).toMatchObject({ added: 0, matched: 2 });
    for (const file of [first, second]) {
      expect((await preview(file)).rows.every((r) => r.certain)).toBe(true);
    }
    expect(await entries()).toHaveLength(2);
  });

  it('finds them when every bank id differs', async () => {
    const ids = (a: string, b: string) =>
      ofxFile([
        ['2026-03-10', -5_000, 'Shop', a],
        ['2026-03-12', -700, 'Cafe', b],
      ]);
    await importFile(ids('A1', 'A2'));
    expect(await importFile(ids('B1', 'B2'))).toMatchObject({
      added: 0,
      matched: 2,
    });
    expect(await entries()).toHaveLength(2);
  });

  it('still takes a second payment from a later period as new', async () => {
    const original: Line = ['2026-03-05', -450, 'Cafe'];
    const again: Line = ['2026-03-08', -450, 'Cafe'];
    await importFile(csvFile([original]));
    const later = await preview(
      csvFile([['2026-03-07', -100, 'Kiosk'], again]),
    );
    expect(later.rows.map((r) => r.status)).toEqual(['new', 'new']);
    expect((await preview(csvFile([original, again]))).rows).toMatchObject([
      { status: 'logged', certain: true },
      { status: 'new', changed: false },
    ]);
  });

  it('lets the user say a changed row is a different one', async () => {
    await importFile(csvFile([['2026-03-10', -5_000, 'PENDING SHOP']]));
    await importFile(csvFile([['2026-03-10', -5_000, 'Shop Ltd']]), {
      decisions: [{ row: 0, action: 'add' }],
    });
    expect(await entries()).toHaveLength(2);
  });
});

describe('memory stays with the entry', () => {
  const file = csvFile([['2026-03-05', -450, 'Corner cafe']]);
  const only = async () => {
    const [entry] = await entries();
    if (entry === undefined) throw new Error('no entry');
    return entry;
  };
  const edit = async (id: string, amountMinor: number) =>
    ok(
      h.alice.post(`/v1/transactions/${id}/edit`, {
        kind: 'expense',
        accountId: everyday,
        amount: eur(amountMinor),
        categoryId: food,
        occurredOn: '2026-03-20',
      }),
    );

  it('through an edit and going back', async () => {
    await importFile(file);
    const first = await only();
    await edit(first.id, 999);
    expect((await preview(file)).rows[0]).toMatchObject({
      status: 'logged',
      certain: true,
    });
    await ok(h.alice.post(`/v1/transactions/${first.id}/revert`));
    expect((await preview(file)).rows[0]?.certain).toBe(true);
  });

  it('leaves a deleted one out until the user includes it, or restores it', async () => {
    await importFile(file);
    const first = await only();
    await ok(h.alice.post(`/v1/transactions/${first.id}/reverse`, {}));
    const review = await preview(file);
    expect(states(review)).toEqual([['left-out', 'skip', 'undone']]);
    expect(await importFile(file)).toMatchObject({ added: 0 });
    await ok(h.alice.post(`/v1/transactions/${first.id}/restore`));
    expect((await preview(file)).rows[0]?.status).toBe('logged');
    await ok(h.alice.post(`/v1/transactions/${(await only()).id}/reverse`, {}));
    await importFile(file, { decisions: [{ row: 0, action: 'add' }] });
    expect(await entries()).toHaveLength(1);
    expect((await preview(file)).rows[0]?.certain).toBe(true);
  });
});

describe('transfers', () => {
  it('records one, and the other account’s file finds it', async () => {
    await importFile(csvFile([['2026-03-10', -5_000, 'To savings']]), {
      decisions: [{ row: 0, transferAccountId: rainy }],
    });
    expect([await balance(), await balance(rainy)]).toEqual([95_000, 55_000]);
    const theirs = await preview(
      csvFile([['2026-03-11', 5_000, 'From everyday']]),
      { accountId: rainy },
    );
    expect(states(theirs)).toEqual([['logged', 'same', null]]);
  });

  it('turns the other account’s entry into the transfer, and back', async () => {
    const theirs = csvFile([['2026-03-11', 5_000, 'From everyday']]);
    await importFile(theirs, { accountId: rainy });
    const mine = csvFile([['2026-03-10', -5_000, 'To savings']]);
    const review = await preview(mine);
    const offer = review.rows[0]?.transferOffer;
    expect(offer).toMatchObject({ accountId: rainy, date: '2026-03-11' });
    const done = await importFile(mine, {
      decisions: [
        {
          row: 0,
          transferAccountId: rainy,
          transferEntryId: offer?.entryId ?? '',
        },
      ],
    });
    expect([await balance(), await balance(rainy)]).toEqual([95_000, 55_000]);
    expect((await entries(rainy)).map((t) => t.kind)).toEqual(['transfer']);
    expect((await preview(theirs, { accountId: rainy })).rows[0]?.status).toBe(
      'logged',
    );

    await ok(
      h.alice.post(`/v1/statements/imports/${done.importId ?? ''}/undo`),
    );
    expect([await balance(), await balance(rainy)]).toEqual([100_000, 55_000]);
    expect((await entries(rainy)).map((t) => t.kind)).toEqual(['income']);
    expect((await preview(theirs, { accountId: rainy })).rows[0]?.certain).toBe(
      true,
    );
    expect((await preview(mine)).rows[0]?.status).toBe('new');
  });

  it('refuses a chosen entry that can no longer be taken', async () => {
    const got = await commit(csvFile([['2026-03-10', -5_000, 'x']]), {
      decisions: [
        { row: 0, transferAccountId: rainy, transferEntryId: 'gone' },
      ],
    });
    expect([got.status, code(got)]).toEqual([409, 'statement_stale']);
  });
});

describe('balances', () => {
  it('leaves out what a balance already accounts for, and the future', async () => {
    await ok(
      h.alice.post(`/v1/accounts/${everyday}/reconcile`, {
        balance: eur(100_000),
        on: '2026-03-10',
      }),
    );
    const file = csvFile([
      ['2026-02-28', -100, 'Before'],
      ['2026-03-10', -200, 'Settled'],
      ['2026-03-11', -300, 'After'],
      ['2026-04-02', -400, 'Ahead'],
    ]);
    const review = await preview(file);
    expect(states(review)).toEqual([
      ['left-out', 'skip', 'before-opening'],
      ['left-out', 'skip', 'reconciled'],
      ['new', 'add', null],
      ['left-out', 'skip', 'future'],
    ]);
    await importFile(file, {
      decisions: [
        { row: 0, action: 'add' },
        { row: 3, action: 'add' },
      ],
    });
    expect(await balance()).toBe(100_000 - 100 - 300);
  });

  it('shows the file’s closing balance beside the account’s', async () => {
    const file = ofxFile(
      [['2026-03-05', -450, 'Cafe', 'A1']],
      ['2026-03-31', 99_000],
    );
    expect((await preview(file)).closing).toEqual({
      on: '2026-03-31',
      stated: eur(99_000),
      account: eur(99_550),
      difference: eur(-550),
    });
  });

  it('refuses a file in another currency', async () => {
    const got = await h.alice.post(
      '/v1/statements/preview',
      request(ofxFile([['2026-03-05', -1, 'x']], undefined, 'GBP')),
    );
    expect([got.status, code(got)]).toEqual([400, 'statement_currency']);
  });

  it('knows a bank id again whatever the row says', async () => {
    await importFile(ofxFile([['2026-03-05', -450, 'Cafe', 'A1']]));
    const review = await preview(
      ofxFile([['2026-03-20', -999, 'Renamed', 'A1']]),
    );
    expect(review.rows[0]).toMatchObject({ status: 'logged', certain: true });
  });
});

describe('undo', () => {
  it('takes an import back, leaving what was changed since', async () => {
    const before = (await ok(h.alice.get('/v1/today'))).body;
    const hand = await spend(450, '2026-03-05');
    await ok(h.alice.post(`/v1/transactions/${hand.id}/reverse`, {}));
    const file = csvFile(lines);
    const done = await importFile(file);
    const [listed] = statementImportListSchema.parse(
      (await ok(h.alice.get('/v1/statements/imports'))).body,
    ).imports;
    expect(listed).toMatchObject({ id: done.importId, entries: 3 });
    const undo = `/v1/statements/imports/${done.importId ?? ''}/undo`;
    expect(
      statementUndoSchema.parse((await ok(h.alice.post(undo))).body),
    ).toEqual({ undone: 3, kept: 0 });
    expect(await balance()).toBe(100_000);
    expect((await ok(h.alice.get('/v1/today'))).body).toEqual(before);
    expect((await h.alice.post(undo)).status).toBe(409);
    // The file is new again, so it can be imported another way.
    expect(states(await preview(file))).toEqual([
      ['new', 'add', null],
      ['new', 'add', null],
      ['new', 'add', null],
    ]);
    expect(await importFile(file)).toMatchObject({ added: 3 });
  });

  it('remembers what was deleted alone or kept', async () => {
    const file = csvFile(lines);
    const done = await importFile(file);
    const [a, b] = await entries();
    await ok(h.alice.post(`/v1/transactions/${a?.id ?? ''}/reverse`, {}));
    await ok(
      h.alice.post(`/v1/transactions/${b?.id ?? ''}/edit`, {
        kind: b?.kind,
        accountId: everyday,
        amount: eur(2_000),
        categoryId: b?.kind === 'income' ? other : food,
      }),
    );
    await ok(
      h.alice.post(`/v1/statements/imports/${done.importId ?? ''}/undo`),
    );
    const review = await preview(file);
    expect(review.rows.map((r) => r.status).sort()).toEqual([
      'left-out',
      'logged',
      'new',
    ]);
    expect(review.rows.find((r) => r.status === 'left-out')?.reason).toBe(
      'undone',
    );
  });

  it('counts an edited entry and leaves it', async () => {
    const done = await importFile(csvFile(lines));
    const [first] = await entries();
    await ok(
      h.alice.post(`/v1/transactions/${first?.id ?? ''}/edit`, {
        kind: first?.kind,
        accountId: everyday,
        amount: eur(2_000),
        categoryId: other,
        note: 'Changed',
      }),
    );
    const got = await ok(
      h.alice.post(`/v1/statements/imports/${done.importId ?? ''}/undo`),
    );
    expect(got.body).toEqual({ undone: 2, kept: 1 });
    expect(await entries()).toHaveLength(1);
  });

  it('keeps a purchase that has been refunded since', async () => {
    const file = csvFile(lines);
    const done = await importFile(file);
    const [bought] = (await entries()).filter((t) => t.kind === 'expense');
    await ok(
      h.alice.post('/v1/refunds', {
        purchaseId: bought?.id,
        accountId: everyday,
        amount: eur(100),
      }),
    );
    const got = await ok(
      h.alice.post(`/v1/statements/imports/${done.importId ?? ''}/undo`),
    );
    expect(got.body).toEqual({ undone: 2, kept: 1 });
    expect(await balance()).toBe(100_000 - 450 + 100);
    expect((await preview(file)).rows.map((r) => r.status).sort()).toEqual([
      'logged',
      'new',
      'new',
    ]);
  });

  it('is only the owner’s', async () => {
    const done = await importFile(csvFile(lines));
    const got = await h.bob.post(
      `/v1/statements/imports/${done.importId ?? ''}/undo`,
    );
    expect(got.status).toBe(404);
    const preview = await h.bob.post(
      '/v1/statements/preview',
      request(csvFile(lines)),
    );
    expect(preview.status).toBe(404);
  });
});

// Counted in rows read, not in time: reading the ledger again for every
// entry would read four times as much for twice the entries.
describe('the cost of an undo', () => {
  async function rowsRead(count: number): Promise<number> {
    const file = csvFile(
      Array.from({ length: count }, (_, i): Line => [
        `2026-03-${String(2 + (i % 25)).padStart(2, '0')}`,
        -100 - i,
        `Stall ${String(i)}`,
      ]),
    );
    const done = await importFile(file);
    let read = 0;
    const counting = h.db.withPlugin({
      transformQuery: (args) => args.node,
      transformResult: ({ result }) => {
        read += result.rows.length;
        return Promise.resolve(result);
      },
    });
    const { userId } = await h.db
      .selectFrom('statement_imports')
      .select('user_id as userId')
      .where('id', '=', done.importId ?? '')
      .executeTakeFirstOrThrow();
    expect(
      await undoStatementImport(counting, userId, done.importId ?? '', now()),
    ).toEqual({ undone: count, kept: 0 });
    return read;
  }

  it('grows with the entries, not with their square', async () => {
    const small = await rowsRead(100);
    await h.close();
    await setUp();
    const large = await rowsRead(200);
    expect(large / small).toBeLessThan(2.6);
  });
});

describe('while data is held', () => {
  it('writes nothing', async () => {
    const app = createTestApp(h.db, { now, importHeld: () => true });
    const alice = createClient(app, 'alice');
    const got = await alice.post(
      '/v1/statements/commit',
      request(csvFile(lines)),
    );
    expect([got.status, code(got)]).toEqual([409, 'import_held']);
    expect(await entries()).toEqual([]);
  });
});

describe('the JSON bundle', () => {
  it('keeps what a statement was, so a restored ledger knows it', async () => {
    const file = csvFile(lines);
    const ofx = ofxFile([['2026-03-20', -700, 'Cafe', 'A1']]);
    await importFile(file);
    await importFile(ofx);
    const gone = (await entries()).find((t) => t.note === 'Sold a lamp');
    await ok(h.alice.post(`/v1/transactions/${gone?.id ?? ''}/reverse`, {}));

    const bundle = (await ok(h.alice.get('/v1/export?format=json'))).body as {
      statementKeys: unknown[];
    };
    expect(bundle.statementKeys).toHaveLength(4);
    expect(bundle.statementKeys).toContainEqual(
      expect.objectContaining({ bankId: 'A1', date: '2026-03-20' }),
    );
    await ok(h.bob.post('/v1/import', bundle));
    const accounts = (await ok(h.bob.get('/v1/accounts'))).body as {
      accounts: { id: string; name: string }[];
    };
    const theirs = accounts.accounts.find((a) => a.name === 'Everyday')?.id;
    const read = async (text: string) =>
      statementPreviewSchema.parse(
        (
          await ok(
            h.bob.post(
              '/v1/statements/preview',
              request(text, { accountId: theirs ?? '' }),
            ),
          )
        ).body,
      );
    expect((await read(file)).rows.map((r) => [r.status, r.reason])).toEqual([
      ['logged', null],
      ['logged', null],
      ['left-out', 'undone'],
    ]);
    expect((await read(ofx)).rows[0]?.status).toBe('logged');
    const back = (await ok(h.bob.get('/v1/export?format=json'))).body as {
      statementKeys: unknown[];
    };
    expect(back.statementKeys).toHaveLength(4);
  });

  it('leaves the field out of a ledger that never imported', async () => {
    const got = await ok(h.alice.get('/v1/export?format=json'));
    expect(got.body).not.toHaveProperty('statementKeys');
  });
});
