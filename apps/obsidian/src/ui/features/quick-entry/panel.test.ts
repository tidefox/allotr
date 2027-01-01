import { money } from '@allotr/shared';
import { describe, expect, it } from 'vitest';
import { context, entry } from './fixtures.ts';
import {
  blankInput,
  firstError,
  hasContent,
  isSpread,
  resolve,
  switchesFor,
  toggle,
  toRequest,
  withKind,
  type PanelContext,
  type PanelInput,
} from './panel.ts';
import { previewRequest } from './preview.ts';
import { recentNotes } from './recents.ts';

const seen = (ctx: PanelContext) => ({
  ...ctx,
  recents: recentNotes(
    [entry('Bakery', 'card', -400)],
    'expense',
    ctx.accounts,
    ctx.categories,
  ),
});
const input = (more: Partial<PanelInput> = {}): PanelInput => ({
  ...blankInput,
  ...more,
});
const person = (name: string, amount: string, edited: boolean) => ({
  person: name,
  amount,
  dueOn: '',
  edited,
});
const send = (more: Partial<PanelInput>, ctx = context()) => {
  const typed = input(more);
  return toRequest(typed, resolve(typed, ctx).draft, ctx);
};

describe('resolve', () => {
  it('takes the account and category of a known payee, as suggestions', () => {
    const resolved = resolve(input({ note: 'bakery' }), seen(context()));
    expect(resolved.draft).toMatchObject({
      accountId: 'card',
      categoryId: 'food',
    });
    expect(resolved).toMatchObject({
      accountFrom: 'usual',
      categoryFrom: 'usual',
    });
  });

  it('never overrides what was chosen', () => {
    const resolved = resolve(
      input({ note: 'Bakery', accountId: 'main', categoryId: 'fun' }),
      seen(context()),
    );
    expect(resolved.draft).toMatchObject({
      accountId: 'main',
      categoryId: 'fun',
    });
    expect(resolved).toMatchObject({ accountFrom: null, categoryFrom: null });
  });

  it('starts at the last used account, but never fills in its category', () => {
    const resolved = resolve(
      input({ note: 'Somewhere new' }),
      context({
        lastUsed: { expense: { accountId: 'card', categoryId: 'fun' } },
      }),
    );
    expect(resolved.draft).toMatchObject({ accountId: 'card', categoryId: '' });
    expect(resolved.accountFrom).toBe('last');
  });

  it("puts the command line's account before the usual one", () => {
    const { draft } = resolve(
      input({ note: 'Bakery' }),
      seen(context({ intoAccountId: 'main' })),
    );
    expect(draft.accountId).toBe('main');
  });

  it('never moves money to the account it comes from', () => {
    const { draft } = resolve(
      input({ kind: 'transfer', accountId: 'card', toAccountId: 'card' }),
      context(),
    );
    expect(draft.accountId).toBe('card');
    expect(draft.toAccountId).not.toBe('card');
  });

  it('fills the time in for today only, when the setting says so', () => {
    const ctx = context({ now: '09:30' });
    const time = (more: Partial<PanelInput>) =>
      resolve(input(more), ctx).draft.occurredTime;
    expect(time({})).toBe('09:30');
    expect(time({ day: '2026-03-09' })).toBe('');
    expect(time({ time: '' })).toBe('');
    expect(time({ people: [] })).toBe('');
  });
});

describe('a payee in the panel', () => {
  const payee = (more: Partial<PanelContext['payees'][number]> = {}) => ({
    id: 'p-1',
    name: 'Corner Cafe',
    expenseCategoryId: null,
    incomeCategoryId: null,
    lastExpenseCategoryId: null,
    lastIncomeCategoryId: null,
    archived: false,
    inUse: true,
    ...more,
  });
  const ctx = (more: Partial<PanelContext['payees'][number]>) =>
    seen(context({ payees: [payee(more)] }));
  const categoryOf = (typed: Partial<PanelInput>, from: PanelContext) =>
    resolve(input(typed), from).draft.categoryId;

  it('brings its default category, else the last one used with it', () => {
    const typed = { payee: ' corner  cafe' };
    expect(
      categoryOf(
        typed,
        ctx({ expenseCategoryId: 'fun', lastExpenseCategoryId: 'food' }),
      ),
    ).toBe('fun');
    expect(categoryOf(typed, ctx({ lastExpenseCategoryId: 'fun' }))).toBe(
      'fun',
    );
    // Before what the note is usually filed under.
    expect(
      categoryOf(
        { ...typed, note: 'Bakery' },
        ctx({ expenseCategoryId: 'fun' }),
      ),
    ).toBe('fun');
  });

  it('never overrides a chosen category', () => {
    expect(
      categoryOf(
        { payee: 'Corner Cafe', categoryId: 'food' },
        ctx({ expenseCategoryId: 'fun' }),
      ),
    ).toBe('food');
  });

  it('is sent only when given, and not by a transfer or a shared bill', () => {
    const body = (typed: Partial<PanelInput>) => {
      const result = send({ amount: '5', categoryId: 'food', ...typed });
      return result.ok ? result.request.body : null;
    };
    expect(body({ payee: ' Corner  Cafe ' })).toMatchObject({
      payee: 'Corner Cafe',
    });
    expect(body({})).not.toHaveProperty('payee');
    expect(withKind(input({ payee: 'Corner Cafe' }), 'transfer').payee).toBe(
      '',
    );
    expect(withKind(input({ payee: 'Corner Cafe' }), 'income').payee).toBe(
      'Corner Cafe',
    );
    expect(
      toggle(input({ payee: 'Corner Cafe' }), 'people', 'food').payee,
    ).toBe('');
  });
});

describe('switches', () => {
  it('keeps the amount, payee, account and day when the kind changes', () => {
    const changed = withKind(
      input({ amount: '5', note: 'x', categoryId: 'food', monthly: true }),
      'income',
    );
    expect(changed).toMatchObject({
      kind: 'income',
      amount: '5',
      note: 'x',
      categoryId: null,
      monthly: false,
    });
  });

  it('puts out what a shared bill cannot carry', () => {
    const shared = toggle(
      input({ outside: true, foreignCurrency: 'EUR', monthly: true }),
      'people',
      '',
    );
    expect(shared).toMatchObject({
      people: [],
      outside: false,
      foreignCurrency: '',
      monthly: false,
    });
    for (const name of ['categories', 'monthly', 'outside'] as const)
      expect(toggle(shared, name, 'food').people).toBeNull();
  });

  it('starts a split with the category that was chosen', () => {
    const split = toggle(input(), 'categories', 'food');
    expect(split.lines.map((line) => line.categoryId)).toEqual(['food', '']);
    expect(toggle(split, 'categories', '')).toMatchObject({
      lines: [],
      categoryId: 'food',
    });
  });

  it('spreads an entry as its category says, until the switch is used', () => {
    const base = context();
    const ctx = {
      ...base,
      categories: base.categories.map((c) =>
        c.id === 'fun' ? { ...c, spread: true } : c,
      ),
    };
    const spreads = (typed: PanelInput) =>
      isSpread(typed, resolve(typed, ctx).draft, ctx.categories);
    const body = (typed: PanelInput) => {
      const result = toRequest(typed, resolve(typed, ctx).draft, ctx);
      return result.ok ? result.request.body : null;
    };
    const fun = input({ amount: '5', categoryId: 'fun' });
    expect(spreads(fun)).toBe(true);
    expect(spreads(input({ categoryId: 'food' }))).toBe(false);
    // Left alone, the server decides.
    expect(body(fun)).not.toHaveProperty('spread');

    const off = toggle(fun, 'spread', 'fun', true);
    expect(spreads(off)).toBe(false);
    expect(body(off)).toMatchObject({ spread: false });
    // Back to what the category says: it follows it again.
    const back = toggle(off, 'spread', 'fun', true);
    expect(back.spread).toBeNull();
    expect(spreads(back)).toBe(true);
  });

  it('never spreads gift money or a monthly bill', () => {
    const spread = input({ categoryId: 'food', spread: true });
    for (const name of ['outside', 'monthly'] as const) {
      expect(toggle(spread, name, 'food').spread).toBeNull();
      expect(
        toggle(input({ [name]: true }), 'spread', 'food', false),
      ).toMatchObject({ spread: true, [name]: false });
    }
  });

  it('offers only what a kind can do', () => {
    expect(switchesFor('transfer')).toEqual([]);
    expect(switchesFor('income')).toEqual(['categories']);
  });
});

describe('toRequest', () => {
  it('lets one blank share take the rest', () => {
    const result = send({
      amount: '10',
      lines: [
        { categoryId: 'food', amount: '3.50' },
        { categoryId: 'fun', amount: '' },
      ],
    });
    expect(result).toMatchObject({
      ok: true,
      request: {
        type: 'entry',
        body: {
          lines: [{ amount: money(350, 'USD') }, { amount: money(650, 'USD') }],
        },
      },
    });
  });

  it('shares a bill evenly until an amount is typed, the rest is mine', () => {
    const result = send({
      amount: '10',
      categoryId: 'food',
      people: [person('Sam', '', false), person('Robin', '4', true)],
    });
    expect(result.ok && result.request.type === 'iou').toBe(true);
    if (!result.ok || result.request.type !== 'iou') return;
    const { people, ownShare } = result.request.body;
    const total =
      people.reduce((sum, person) => sum + person.amount.amountMinor, 0) +
      (ownShare?.amount.amountMinor ?? 0);
    expect(total).toBe(1000);
    expect(people[1]?.amount).toEqual(money(400, 'USD'));
  });

  it('says what is missing, in the order of the panel', () => {
    const result = send({});
    expect(result.ok).toBe(false);
    if (result.ok || result.problem.at !== 'draft') return;
    const { draft } = resolve(input(), context());
    expect(firstError(draft, result.problem.errors)).toBe('amount');
  });

  it('asks who shares the bill, and what a bill is called', () => {
    const base = { amount: '10', categoryId: 'food' };
    expect(send({ ...base, people: [] })).toMatchObject({
      problem: { at: 'people', reason: 'none' },
    });
    expect(
      send({
        ...base,
        people: [person('Sam', '11', true)],
      }),
    ).toMatchObject({ problem: { at: 'people', reason: 'exceeds' } });
    expect(send({ ...base, monthly: true })).toMatchObject({
      problem: { at: 'note' },
    });
  });
});

describe('previewRequest', () => {
  const asks = (more: Partial<PanelInput>) => {
    const typed = input({ amount: '10', categoryId: 'food', ...more });
    return previewRequest(typed, send(typed))?.type ?? null;
  };

  it('asks only where the server can answer', () => {
    expect(asks({})).toBe('entry');
    expect(asks({ people: [person('Sam', '', false)] })).toBe('iou');
    expect(asks({ outside: true })).toBeNull();
    expect(asks({ monthly: true, note: 'Gym' })).toBeNull();
    expect(asks({ kind: 'income', categoryId: 'pay' })).toBeNull();
    expect(asks({ amount: '' })).toBeNull();
  });
});

it('keeps an unfinished entry only when something was typed', () => {
  expect(hasContent(blankInput)).toBe(false);
  expect(hasContent(input({ accountId: 'card' }))).toBe(false);
  expect(hasContent(input({ amount: '1' }))).toBe(true);
});
