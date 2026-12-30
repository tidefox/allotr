import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  billSchema,
  recurringListSchema,
  recurringSchema,
  transactionSchema,
} from '@allotr/shared';
import { runRecurring } from './recurring.ts';
import { listReminders, runReminders } from './reminders.ts';
import { runScheduled } from '../plugin/scheduler.ts';
import type { TestResponse } from './testing/http-client.ts';
import { startWithTwoUsers, type TwoUsers } from './testing/users.ts';

// Repeating income and transfers (docs/domain.md "Recurring entries"). The
// clock starts on 10 March 2026 (UTC) and moves where a test says. A made-up
// 1,000.00 is on budget and 0 in savings.

let clock: Date;
const at = (day: string) => {
  clock = new Date(`${day}T12:00:00Z`);
};
const eur = (amountMinor: number) => ({ amountMinor, currency: 'EUR' });

let h: TwoUsers;
let everyday: string;
let savings: string;
let dollars: string;
let other: string;
let paycheck: string;

const code = (response: TestResponse) =>
  (response.body as { code?: string }).code;

async function ok(response: Promise<TestResponse>): Promise<TestResponse> {
  const got = await response;
  expect(got.status, JSON.stringify(got.body)).toBeLessThan(300);
  return got;
}

async function account(
  name: string,
  balance: number,
  over: Record<string, unknown> = {},
): Promise<string> {
  const made = await ok(
    h.alice.post('/v1/accounts', {
      name,
      currency: 'EUR',
      openingBalance: eur(balance),
      ...over,
    }),
  );
  return (made.body as { id: string }).id;
}

type Category = { id: string; name: string; isPaycheck: boolean };

async function categories(): Promise<Category[]> {
  const list = await ok(h.alice.get('/v1/categories'));
  return (list.body as { categories: Category[] }).categories;
}

const list = async () =>
  recurringListSchema.parse((await ok(h.alice.get('/v1/recurring'))).body)
    .recurring;

async function one(id: string) {
  const found = (await list()).find((r) => r.id === id);
  if (found === undefined) throw new Error('not listed');
  return found;
}

const interest = (over: Record<string, unknown> = {}) => ({
  kind: 'income',
  accountId: everyday,
  amount: eur(1_500),
  categoryId: other,
  note: 'Interest',
  schedule: { unit: 'month', every: 1, first: '2026-03-15' },
  ...over,
});

const move = (over: Record<string, unknown> = {}) => ({
  kind: 'transfer',
  fromAccountId: everyday,
  toAccountId: savings,
  amount: eur(10_000),
  schedule: { unit: 'week', every: 1, first: '2026-03-12' },
  ...over,
});

async function create(body: Record<string, unknown>) {
  return recurringSchema.parse(
    (await ok(h.alice.post('/v1/recurring', body))).body,
  );
}

const post = () => runRecurring(h.db, clock);

async function entries() {
  const got = await ok(h.alice.get('/v1/transactions?limit=200&undone=hide'));
  return (got.body as { transactions: unknown[] }).transactions
    .map((t) => transactionSchema.parse(t))
    .filter((t) => t.note !== null || t.recurring !== undefined)
    .reverse();
}

const days = async () => (await entries()).map((t) => t.occurredOn);

async function logByHand(over: Record<string, unknown> = {}) {
  const made = await ok(
    h.alice.post('/v1/transactions', {
      kind: 'income',
      accountId: everyday,
      amount: eur(1_500),
      categoryId: other,
      note: 'from the bank',
      ...over,
    }),
  );
  return (made.body as { id: string }).id;
}

const log = (id: string, dueOn: string, body: object = {}) =>
  h.alice.post(`/v1/recurring/${id}/dates/${dueOn}/log`, body);
const skip = (id: string, dueOn: string) =>
  h.alice.post(`/v1/recurring/${id}/dates/${dueOn}/skip`);
const reopen = (id: string, dueOn: string) =>
  h.alice.delete(`/v1/recurring/${id}/dates/${dueOn}`);
const openDays = async (id: string) => (await one(id)).open.map((o) => o.dueOn);

beforeEach(async () => {
  at('2026-03-10');
  h = await startWithTwoUsers({ now: () => clock });
  await ok(
    h.alice.patch('/v1/settings/ledger', {
      defaultCurrency: 'EUR',
      paydayRule: 'manual',
      paydayOverride: '2026-04-30',
    }),
  );
  everyday = await account('Everyday', 100_000);
  savings = await account('Rainy day', 0, { budgetGroup: 'off' });
  dollars = await account('Dollars', 0, {
    currency: 'USD',
    openingBalance: { amountMinor: 0, currency: 'USD' },
  });
  const all = await categories();
  paycheck = all.find((c) => c.isPaycheck)?.id ?? '';
  other = all.find((c) => c.name === 'Other income')?.id ?? '';
});

afterEach(() => h.close());

describe('a reminded entry', () => {
  it('records nothing until it is logged', async () => {
    const made = await create(interest());
    expect(made).toMatchObject({
      mode: 'remind',
      nextDueOn: '2026-03-15',
      open: [],
    });
    at('2026-03-16');
    expect(await openDays(made.id)).toEqual(['2026-03-15']);
    expect(await post()).toEqual({ posted: 0, held: 0 });
    expect(await entries()).toEqual([]);
  });

  it('is in the reminder feed once, on its due date', async () => {
    await create(interest());
    await runReminders(h.db, clock);
    at('2026-03-15');
    await runReminders(h.db, clock);
    await runReminders(h.db, clock);
    const feed = await listReminders(h.db, 'alice');
    expect(
      feed.reminders.filter((r) => r.kind === 'recurring_due'),
    ).toMatchObject([{ title: 'Interest was expected 2026-03-15' }]);
  });

  it('is logged once, on its due date or with another amount and day', async () => {
    const { id } = await create(interest());
    at('2026-04-16');
    await ok(log(id, '2026-03-15'));
    expect(code(await log(id, '2026-03-15'))).toBe('recurring_already_logged');
    await ok(
      log(id, '2026-04-15', {
        amount: eur(1_600),
        occurredOn: '2026-04-16',
      }),
    );
    expect(
      (await entries()).map((t) => [t.occurredOn, t.recurring?.auto]),
    ).toEqual([
      ['2026-03-15', false],
      ['2026-04-16', false],
    ]);
    expect(await openDays(id)).toEqual([]);
    expect(code(await log(id, '2026-04-14'))).toBe('not_a_due_date');
  });

  it('stays open until skipped, and a skip can be taken back', async () => {
    const { id } = await create(interest());
    at('2026-04-20');
    await ok(skip(id, '2026-03-15'));
    expect(await openDays(id)).toEqual(['2026-04-15']);
    expect(code(await log(id, '2026-03-15'))).toBe('recurring_skipped');
    await ok(reopen(id, '2026-03-15'));
    expect(await openDays(id)).toEqual(['2026-03-15', '2026-04-15']);
  });
});

describe('auto-posting', () => {
  const auto = (over: Record<string, unknown> = {}) =>
    create(move({ mode: 'auto', ...over }));

  it('posts on the due date, once, and never before', async () => {
    const { id } = await auto();
    expect(await post()).toEqual({ posted: 0, held: 0 });
    at('2026-03-12');
    await Promise.all([post(), post()]);
    await post();
    expect(await days()).toEqual(['2026-03-12']);
    const [entry] = await entries();
    expect(entry).toMatchObject({
      kind: 'transfer',
      source: 'system',
      recurring: { id, dueOn: '2026-03-12', auto: true },
    });
    expect((await one(id)).open).toEqual([]);
  });

  it('catches up at most three dates and offers the older ones', async () => {
    const { id } = await auto();
    at('2026-04-10');
    await post();
    await post();
    expect(await days()).toEqual(['2026-03-26', '2026-04-02', '2026-04-09']);
    expect(await openDays(id)).toEqual(['2026-03-12', '2026-03-19']);
  });

  it('does not post an undone date again, and asks for it', async () => {
    const { id } = await auto();
    at('2026-03-12');
    await post();
    const [entry] = await entries();
    await ok(h.alice.post(`/v1/transactions/${entry?.id ?? ''}/reverse`, {}));
    await post();
    expect(await entries()).toEqual([]);
    expect(await openDays(id)).toEqual(['2026-03-12']);
    // Restoring it closes the date again.
    await ok(h.alice.post(`/v1/transactions/${entry?.id ?? ''}/restore`));
    expect(await openDays(id)).toEqual([]);
    expect((await entries())[0]?.recurring?.dueOn).toBe('2026-03-12');
  });

  it('does not post a skipped date, even when the skip is taken back', async () => {
    const { id } = await auto();
    await ok(skip(id, '2026-03-12'));
    at('2026-03-12');
    await post();
    await ok(reopen(id, '2026-03-12'));
    await post();
    expect(await entries()).toEqual([]);
    expect(await openDays(id)).toEqual(['2026-03-12']);
  });

  it('starts from the day it is turned on', async () => {
    const made = await create(move());
    at('2026-03-20');
    await ok(h.alice.patch(`/v1/recurring/${made.id}`, { mode: 'auto' }));
    await post();
    expect(await entries()).toEqual([]);
    expect(await openDays(made.id)).toEqual(['2026-03-12', '2026-03-19']);
  });

  it.each([
    [
      'a paycheck',
      () => interest({ categoryId: paycheck }),
      'recurring_paycheck_auto',
    ],
    [
      'a transfer between currencies',
      () =>
        move({
          toAccountId: dollars,
          received: { amountMinor: 11_000, currency: 'USD' },
        }),
      'recurring_currencies_auto',
    ],
  ])('is refused for %s', async (_, body, refusal) => {
    const refused = await h.alice.post('/v1/recurring', {
      ...body(),
      mode: 'auto',
    });
    expect(refused.status).toBe(400);
    expect(code(refused)).toBe(refusal);
    const reminded = await create(body());
    expect(
      code(
        await h.alice.patch(`/v1/recurring/${reminded.id}`, { mode: 'auto' }),
      ),
    ).toBe(refusal);
  });

  const toDollars = () => ({
    toAccountId: dollars,
    received: { amountMinor: 11_000, currency: 'USD' },
  });

  it('cannot be edited into a transfer between currencies', async () => {
    const { id } = await create(move({ mode: 'auto' }));
    const refused = await h.alice.patch(`/v1/recurring/${id}`, toDollars());
    expect(refused.status).toBe(400);
    expect(code(refused)).toBe('recurring_currencies_auto');
    expect(await one(id)).toMatchObject({ toAccountId: savings });
    await ok(
      h.alice.patch(`/v1/recurring/${id}`, {
        ...toDollars(),
        mode: 'remind',
      }),
    );
  });

  it('holds back an imported transfer between currencies', async () => {
    await create(move({ ...toDollars(), mode: 'remind' }));
    const bundle = (await ok(h.alice.get('/v1/export?format=json'))).body as {
      recurring: { mode: string }[];
    };
    for (const template of bundle.recurring) template.mode = 'auto';
    await ok(h.bob.post('/v1/import', bundle));
    at('2026-03-12');
    expect(await post()).toEqual({ posted: 0, held: 0 });
    const theirs = recurringListSchema.parse(
      (await ok(h.bob.get('/v1/recurring'))).body,
    ).recurring;
    expect(theirs).toMatchObject([
      {
        mode: 'auto',
        blocked: 'currencies',
        open: [{ dueOn: '2026-03-12' }],
      },
    ]);
  });

  it('holds back when its category becomes the paycheck one', async () => {
    const { id } = await create(interest({ mode: 'auto' }));
    await ok(
      h.alice.patch(`/v1/categories/${paycheck}`, { isPaycheck: false }),
    );
    await ok(h.alice.patch(`/v1/categories/${other}`, { isPaycheck: true }));
    at('2026-03-15');
    await post();
    expect(await entries()).toEqual([]);
    expect(await one(id)).toMatchObject({
      blocked: 'paycheck',
      open: [{ dueOn: '2026-03-15' }],
    });
  });

  it('stops for an archived account and says so', async () => {
    const spare = await account('Spare', 0);
    const { id } = await create(move({ toAccountId: spare, mode: 'auto' }));
    await ok(h.alice.post(`/v1/accounts/${spare}/archive`, {}));
    at('2026-03-12');
    await post();
    expect(await entries()).toEqual([]);
    expect(await one(id)).toMatchObject({
      blocked: 'account_archived',
      open: [{ dueOn: '2026-03-12' }],
    });
    expect(code(await log(id, '2026-03-12'))).toBe('account_archived');
  });

  it('waits while a conflict is open or the data is being replaced', async () => {
    await auto();
    at('2026-03-12');
    const target = {
      db: h.db,
      exclusive: <T>(work: () => Promise<T>) => work(),
    };
    await runScheduled(target, { replacing: true, conflict: false }, clock);
    expect((await listReminders(h.db, 'alice')).reminders).toEqual([]);
    await runScheduled(target, { replacing: false, conflict: true }, clock);
    expect(await entries()).toEqual([]);
    await runScheduled(target, { replacing: false, conflict: false }, clock);
    expect(await days()).toEqual(['2026-03-12']);
  });
});

describe("the day is the user's", () => {
  it('posts when the date has come in their time zone', async () => {
    await ok(
      h.alice.patch('/v1/settings/ledger', { timeZone: 'Asia/Bangkok' }),
    );
    await create(move({ mode: 'auto' }));
    clock = new Date('2026-03-11T16:59:00Z');
    expect(await post()).toEqual({ posted: 0, held: 0 });
    clock = new Date('2026-03-11T17:01:00Z');
    expect(await post()).toEqual({ posted: 1, held: 0 });
    expect(await days()).toEqual(['2026-03-12']);
  });
});

describe('an entry logged by hand', () => {
  it('holds auto-posting back and can be used for the date', async () => {
    const { id } = await create(interest({ mode: 'auto' }));
    at('2026-03-14');
    const byHand = await logByHand();
    at('2026-03-15');
    expect(await post()).toEqual({ posted: 0, held: 1 });
    expect((await entries()).map((t) => t.id)).toEqual([byHand]);
    expect((await one(id)).open).toMatchObject([
      { dueOn: '2026-03-15', match: { id: byHand, amount: eur(1_500) } },
    ]);
    await ok(log(id, '2026-03-15', { transactionId: byHand }));
    expect(await post()).toEqual({ posted: 0, held: 0 });
    expect(await entries()).toMatchObject([
      { id: byHand, recurring: { id, auto: false } },
    ]);
  });

  it('stays held when the entry is changed or deleted afterwards', async () => {
    const { id } = await create(interest({ mode: 'auto' }));
    at('2026-03-15');
    const byHand = await logByHand();
    await post();
    await ok(h.alice.post(`/v1/transactions/${byHand}/reverse`, {}));
    await post();
    expect(await entries()).toEqual([]);
    expect((await one(id)).open).toEqual([
      { dueOn: '2026-03-15', match: null },
    ]);
  });

  it('is offered in the reminder too', async () => {
    const { id } = await create(interest());
    at('2026-03-15');
    const byHand = await logByHand();
    expect((await one(id)).open).toMatchObject([{ match: { id: byHand } }]);
  });

  it('is not offered when it was what the entry was repeated from', async () => {
    await logByHand();
    const { id } = await create(
      interest({ schedule: { unit: 'week', every: 1, first: '2026-03-17' } }),
    );
    at('2026-03-17');
    expect((await one(id)).open).toEqual([
      { dueOn: '2026-03-17', match: null },
    ]);
  });

  it('cannot be linked when it does not fit or logs another', async () => {
    const { id } = await create(interest());
    const second = await create(interest({ note: 'Second' }));
    at('2026-03-15');
    const elsewhere = await logByHand({ accountId: savings });
    expect(
      code(await log(id, '2026-03-15', { transactionId: elsewhere })),
    ).toBe('recurring_entry_not_fit');
    const byHand = await logByHand();
    await ok(log(id, '2026-03-15', { transactionId: byHand }));
    expect(
      code(await log(second.id, '2026-03-15', { transactionId: byHand })),
    ).toBe('recurring_entry_not_fit');
  });
});

describe('the link with its entry', () => {
  async function logged() {
    const { id } = await create(interest());
    at('2026-03-15');
    const got = await ok(log(id, '2026-03-15'));
    return {
      id,
      entry: (got.body as { transactionId: string }).transactionId,
    };
  }

  const edit = (entry: string, over: Record<string, unknown>) =>
    h.alice.post(`/v1/transactions/${entry}/edit`, {
      kind: 'income',
      accountId: everyday,
      amount: eur(1_700),
      categoryId: other,
      occurredOn: '2026-03-15',
      ...over,
    });

  it('follows an edit and a revert, and opens on delete', async () => {
    const { id, entry } = await logged();
    const done = (await ok(edit(entry, { accountId: savings }))).body as {
      replacement: { id: string; recurring?: unknown };
      notices: unknown[];
    };
    // Another account: the date is open, and said.
    expect(done.notices).toMatchObject([
      { code: 'recurring_unlinked', recurringId: id, dueOn: '2026-03-15' },
    ]);
    expect(await openDays(id)).toEqual(['2026-03-15']);
    await ok(h.alice.post(`/v1/transactions/${entry}/revert`));
    expect(await openDays(id)).toEqual([]);
    const current = (await one(id)).handled[0]?.transactionId ?? '';
    expect(current).not.toBe(entry);
    const again = (await ok(edit(current, {}))).body as {
      replacement: { id: string };
      notices: unknown[];
    };
    expect(again.notices).toEqual([]);
    expect((await one(id)).handled[0]?.transactionId).toBe(
      again.replacement.id,
    );
    await ok(
      h.alice.post(`/v1/transactions/${again.replacement.id}/reverse`, {}),
    );
    expect(await openDays(id)).toEqual(['2026-03-15']);
  });

  it('is removed by unlinking, and the entry stays', async () => {
    const { id, entry } = await logged();
    await ok(reopen(id, '2026-03-15'));
    expect(await openDays(id)).toEqual(['2026-03-15']);
    expect((await entries()).map((t) => t.id)).toEqual([entry]);
    expect((await entries())[0]?.recurring).toBeUndefined();
  });

  it('keeps the entries when the template is deleted', async () => {
    const { id, entry } = await logged();
    await ok(h.alice.delete(`/v1/recurring/${id}`));
    expect(await list()).toEqual([]);
    expect((await entries()).map((t) => t.id)).toEqual([entry]);
  });
});

describe('changing a repeating entry', () => {
  it('keeps open due dates when the schedule changes', async () => {
    const { id } = await create(interest());
    at('2026-03-20');
    const changed = recurringSchema.parse(
      (
        await ok(
          h.alice.patch(`/v1/recurring/${id}`, {
            amount: eur(1_800),
            schedule: { unit: 'month', every: 1, first: '2026-04-01' },
          }),
        )
      ).body,
    );
    expect(changed).toMatchObject({
      nextDueOn: '2026-04-01',
      open: [{ dueOn: '2026-03-15' }],
    });
    at('2026-04-02');
    expect(await openDays(id)).toEqual(['2026-03-15', '2026-04-01']);
  });

  it('leaves what was recorded when the template changes', async () => {
    const { id } = await create(interest());
    at('2026-03-15');
    await ok(log(id, '2026-03-15'));
    await ok(
      h.alice.patch(`/v1/recurring/${id}`, {
        amount: eur(2_000),
        note: 'New rate',
      }),
    );
    expect(await entries()).toMatchObject([{ note: 'Interest' }]);
    at('2026-04-15');
    await ok(log(id, '2026-04-15'));
    expect((await entries()).map((t) => t.note)).toEqual([
      'Interest',
      'New rate',
    ]);
  });

  it('drops what was open when paused, and resumes from that day', async () => {
    const { id } = await create(move({ mode: 'auto' }));
    await ok(h.alice.patch(`/v1/recurring/${id}`, { mode: 'off' }));
    at('2026-03-27');
    expect(await one(id)).toMatchObject({ nextDueOn: null, open: [] });
    await post();
    await ok(h.alice.patch(`/v1/recurring/${id}`, { mode: 'auto' }));
    await post();
    expect(await entries()).toEqual([]);
    at('2026-04-02');
    await post();
    expect(await days()).toEqual(['2026-04-02']);
  });

  it('follows merged categories and payees', async () => {
    const { id } = await create(interest({ mode: 'auto', payee: 'Bank' }));
    const spare = (
      await ok(
        h.alice.post('/v1/categories', { name: 'Spare', kind: 'income' }),
      )
    ).body as { id: string };
    // A category a repeating entry uses is in use.
    expect((await h.alice.delete(`/v1/categories/${other}`)).status).toBe(409);
    await ok(h.alice.delete(`/v1/categories/${other}?mergeInto=${spare.id}`));
    const payees = (await ok(h.alice.get('/v1/payees'))).body as {
      payees: { id: string }[];
    };
    const credit = (
      await ok(h.alice.post('/v1/payees', { name: 'Credit union' }))
    ).body as { id: string };
    await ok(
      h.alice.delete(
        `/v1/payees/${payees.payees[0]?.id ?? ''}?mergeInto=${credit.id}`,
      ),
    );
    expect(await one(id)).toMatchObject({
      categoryId: spare.id,
      payee: 'Credit union',
    });
    at('2026-03-15');
    await post();
    expect(await entries()).toMatchObject([
      { categoryId: spare.id, payee: { name: 'Credit union' } },
    ]);
  });

  it('lets an unused payee go and forgets it', async () => {
    const { id } = await create(interest({ payee: 'Bank' }));
    const payees = (await ok(h.alice.get('/v1/payees'))).body as {
      payees: { id: string }[];
    };
    await ok(h.alice.delete(`/v1/payees/${payees.payees[0]?.id ?? ''}`));
    expect((await one(id)).payee).toBeNull();
  });

  it('keeps each user to their own', async () => {
    const { id } = await create(interest());
    expect((await h.bob.get('/v1/recurring')).body).toEqual({ recurring: [] });
    expect((await h.bob.delete(`/v1/recurring/${id}`)).status).toBe(404);
    expect(
      (await h.bob.patch(`/v1/recurring/${id}`, { mode: 'off' })).status,
    ).toBe(404);
    expect((await h.bob.post('/v1/recurring', interest())).status).not.toBe(
      201,
    );
  });

  it('is not a bill', async () => {
    await create(interest());
    const bills = (await ok(h.alice.get('/v1/bills'))).body as {
      bills: unknown[];
    };
    expect(bills.bills.map((b) => billSchema.parse(b))).toEqual([]);
  });
});

describe('the bundle', () => {
  async function exported() {
    return (await ok(h.alice.get('/v1/export?format=json'))).body as {
      recurring?: unknown[];
      transactions: unknown[];
    };
  }

  it('has no recurring section without one', async () => {
    expect(await exported()).not.toHaveProperty('recurring');
  });

  it('comes back as it was, and importing posts nothing', async () => {
    const weekly = await create(move({ mode: 'auto', tagIds: [] }));
    const monthly = await create(interest({ payee: 'Bank' }));
    at('2026-03-15');
    await post();
    await ok(log(monthly.id, '2026-03-15'));
    at('2026-03-20');
    await ok(skip(weekly.id, '2026-03-19'));
    const bundle = await exported();
    expect(bundle.recurring).toHaveLength(2);
    at('2026-04-10');
    const imported = await ok(h.bob.post('/v1/import', bundle));
    expect(imported.body).toMatchObject({ recurring: 2 });
    const back = (await ok(h.bob.get('/v1/export?format=json'))).body as {
      recurring: unknown[];
      transactions: unknown[];
    };
    // Refs are entry ids, so compare without them.
    const plain = (value: unknown) =>
      JSON.stringify(value, (key, v: unknown) =>
        key === 'ref' || key === 'transaction' ? undefined : v,
      );
    expect(plain(back.recurring)).toBe(plain(bundle.recurring));
    expect(plain(back.transactions)).toBe(plain(bundle.transactions));
    // Only the job posts, later, and not what was already handled.
    await post();
    const theirs = (
      await ok(h.bob.get('/v1/transactions?limit=200&undone=hide'))
    ).body as {
      transactions: { kind: string; occurredOn: string }[];
    };
    expect(
      theirs.transactions
        .filter((t) => t.kind === 'transfer')
        .map((t) => t.occurredOn)
        .sort(),
    ).toEqual(['2026-03-12', '2026-03-26', '2026-04-02', '2026-04-09']);
  });

  it('writes an undone date as waiting', async () => {
    const { id } = await create(interest({ mode: 'auto' }));
    at('2026-03-15');
    await post();
    const [entry] = await entries();
    await ok(h.alice.post(`/v1/transactions/${entry?.id ?? ''}/reverse`, {}));
    const bundle = await exported();
    expect(bundle.recurring).toMatchObject([
      { dates: [{ dueOn: '2026-03-15', outcome: 'open', auto: true }] },
    ]);
    expect(id).toBeTruthy();
  });
});
