import {
  money,
  type AccountView,
  type BudgetView,
  type CategoryView,
  type TransactionView,
} from '@allotr/shared';
import { describe, expect, it } from 'vitest';
import { budgetEntries } from './budget-entries.ts';

const usd = (minor: number) => money(minor, 'USD');
const budget = (id: string, categoryId: string) =>
  ({ id, target: { kind: 'category', categoryId } }) as BudgetView;
const category = (id: string, parentId: string | null) =>
  ({
    id,
    parentId,
    name: `${id.charAt(0).toUpperCase()}${id.slice(1)}`,
  }) as CategoryView;
const accounts = [
  { id: 'daily', budgetGroup: 'on' },
  { id: 'savings', budgetGroup: 'off' },
] as AccountView[];
const categories = [
  category('food', null),
  category('groceries', 'food'),
  category('snacks', 'food'),
  category('fun', null),
];

function entry(
  id: string,
  lines: readonly (readonly [string, number])[],
  patch: Partial<TransactionView> & { from?: string } = {},
): TransactionView {
  const { from = 'daily', ...rest } = patch;
  const total = lines.reduce((sum, [, minor]) => sum + minor, 0);
  return {
    id,
    occurredOn: '2026-10-03',
    note: id,
    funding: 'own',
    billId: null,
    categoryId: lines.length === 1 ? lines[0]?.[0] : null,
    postings: [
      {
        accountId: from,
        systemRole: null,
        amount: usd(-total),
        categoryId: null,
      },
      ...lines.map(([categoryId, minor]) => ({
        accountId: 'expenses',
        systemRole: 'expenses',
        amount: usd(minor),
        categoryId,
      })),
    ],
    ...rest,
  } as TransactionView;
}

const food = budget('b-food', 'food');
const groceries = budget('b-groceries', 'groceries');
const list = (
  of: BudgetView,
  entries: TransactionView[],
  budgets = [food, groceries],
) => budgetEntries(of, budgets, entries, accounts, categories);

describe('budgetEntries', () => {
  it('shows what an entry took as money going out', () => {
    expect(list(groceries, [entry('shop', [['groceries', 1250]])])).toEqual([
      {
        id: 'shop',
        occurredOn: '2026-10-03',
        note: 'shop',
        fallback: 'Groceries',
        amount: usd(-1250),
      },
    ]);
  });
  it('names an entry without a note by its payee, else its category', () => {
    const plain = entry('a', [['groceries', 100]], { note: null });
    const paid = entry('b', [['groceries', 100]], {
      note: null,
      payee: { id: 'p', name: 'Corner grocer' },
    });
    expect(
      list(groceries, [plain, paid]).map((e) => [e.note, e.fallback]),
    ).toEqual([
      [null, 'Groceries'],
      [null, 'Corner grocer'],
    ]);
  });
  it('leaves a sub-budget its own entries', () => {
    const entries = [
      entry('shop', [['groceries', 1250]]),
      entry('bar', [['snacks', 300]]),
    ];
    expect(list(food, entries).map((e) => e.id)).toEqual(['bar']);
    expect(list(food, entries, [food]).map((e) => e.id)).toEqual([
      'shop',
      'bar',
    ]);
  });
  it('takes only its own line of a split entry', () => {
    const split = entry('split', [
      ['groceries', 1000],
      ['fun', 500],
    ]);
    expect(list(groceries, [split])[0]?.amount).toEqual(usd(-1000));
  });
  it('gives no amount when several lines count', () => {
    const split = entry('split', [
      ['groceries', 1000],
      ['snacks', 500],
    ]);
    expect(list(food, [split], [food])[0]?.amount).toBeNull();
  });
  it('leaves out what no budget counts', () => {
    expect(
      list(groceries, [
        entry('bill', [['groceries', 100]], { billId: 'rent' }),
        entry('gift', [['groceries', 100]], { funding: 'outside' }),
        entry('saved', [['groceries', 100]], { from: 'savings' }),
      ]),
    ).toEqual([]);
  });
});
