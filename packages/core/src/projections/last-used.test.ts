import { money } from '@allotr/shared';
import { describe, expect, it } from 'vitest';
import { expense, income, transfer } from '../ledger/build.ts';
import { reverse } from '../ledger/reverse.ts';
import { food, meta, salary } from '../ledger/testing.ts';
import { payeeId, transactionId, type Transaction } from '../ledger/types.ts';
import { findLastUse, lastPayeeCategories, lastUses } from './last-used.ts';
import { card, cash, chart, savings } from './testing.ts';

const usd = (amountMinor: number) => money(amountMinor, 'USD');

const buy = (note: string | null, on: string, account = card) =>
  expense(chart, meta(on, { note }), {
    accountId: account,
    amount: usd(450),
    categoryId: food,
  });

const find = (
  ledger: readonly Transaction[],
  text: string,
  kind: 'expense' | 'income' = 'expense',
) => findLastUse(lastUses(chart, ledger), kind, text);

describe('findLastUse', () => {
  it('finds the latest entry with the payee, ignoring case and spaces', () => {
    const ledger = [
      buy('Corner Cafe', '2026-03-12', cash),
      buy('Corner Cafe', '2026-03-10'),
    ];
    expect(find(ledger, ' corner  CAFE')).toEqual({
      match: 'exact',
      use: {
        note: 'Corner Cafe',
        on: '2026-03-12',
        categoryId: food,
        accountId: cash,
      },
    });
  });

  it('prefers the whole payee to a more recent longer one', () => {
    const ledger = [
      buy('Bakery', '2026-03-01'),
      buy('Bakery on the hill', '2026-03-09'),
    ];
    expect(find(ledger, 'bakery')?.use.note).toBe('Bakery');
    expect(find(ledger, 'baker')).toMatchObject({
      match: 'prefix',
      use: { note: 'Bakery on the hill' },
    });
  });

  it('needs two letters for the beginning of a payee', () => {
    const ledger = [buy('Bakery', '2026-03-01')];
    expect(find(ledger, 'b')).toBeNull();
    expect(find(ledger, 'ba')).not.toBeNull();
    expect(find(ledger, '  ')).toBeNull();
  });

  it('leaves out undone entries and their undos', () => {
    const kept = buy('Bakery', '2026-03-01');
    const undone = buy('Bakery', '2026-03-05', cash);
    const undo = reverse(chart, [kept, undone], undone.id, {
      id: transactionId('undo'),
      createdAt: '2026-03-20T12:00:00.000Z',
    });
    expect(find([kept, undone, undo], 'bakery')?.use.accountId).toBe(card);
  });

  it('keeps spending, income and transfers apart', () => {
    const paid = income(chart, meta('2026-03-02', { note: 'Studio' }), {
      accountId: card,
      amount: usd(90_000),
      categoryId: salary,
    });
    const moved = transfer(chart, meta('2026-03-03', { note: 'Rainy day' }), {
      fromId: card,
      toId: savings,
      sent: usd(5_000),
      categoryId: null,
    });
    const ledger = [paid, moved, buy(null, '2026-03-04')];
    expect(find(ledger, 'studio')).toBeNull();
    expect(find(ledger, 'studio', 'income')?.use.categoryId).toBe(salary);
    expect(find(ledger, 'rainy day')).toBeNull();
  });
});

describe('lastPayeeCategories', () => {
  const bakery = payeeId('bakery');
  const oldName = payeeId('old');
  const payees = new Map([
    [bakery, { id: bakery, name: 'Bakery' }],
    [oldName, { id: bakery, name: 'Bakery' }],
  ]);
  const at = (payee: typeof bakery, on: string, category = food) =>
    expense(chart, meta(on, { payeeId: payee }), {
      accountId: card,
      amount: usd(450),
      categoryId: category,
    });

  it('takes the latest category, through a merge', () => {
    const found = lastPayeeCategories(
      [at(bakery, '2026-03-01'), at(oldName, '2026-03-09', salary)],
      payees,
    );
    expect(found.expense.get(bakery)).toBe(salary);
    expect(found.income.size).toBe(0);
  });

  it('forgets an undone entry, and ignores notes', () => {
    const bought = at(bakery, '2026-03-01');
    const undo = reverse(chart, [bought], bought.id, {
      id: transactionId('undo-9'),
      createdAt: '2026-03-20T12:00:00.000Z',
    });
    const found = lastPayeeCategories(
      [bought, undo, buy('Bakery', '2026-03-02')],
      payees,
    );
    expect(found.expense.size).toBe(0);
  });
});
