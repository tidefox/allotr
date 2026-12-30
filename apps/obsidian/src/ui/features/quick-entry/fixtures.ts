import {
  money,
  type AccountView,
  type CategoryView,
  type TransactionView,
} from '@allotr/shared';
import type { PanelContext } from './panel.ts';

// Made-up accounts, categories and entries for the tests of this folder.

export function account(
  id: string,
  currency = 'USD',
  more: Partial<AccountView> = {},
): AccountView {
  return {
    id,
    name: id,
    kind: 'asset',
    currency,
    budgetGroup: 'on',
    balance: money(0, currency),
    archived: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    poolId: 'pool-budget',
    lastReconciledOn: null,
    ...more,
  } as AccountView;
}

export function category(
  id: string,
  kind: 'expense' | 'income' = 'expense',
  more: Partial<CategoryView> = {},
): CategoryView {
  return {
    id,
    name: id,
    kind,
    parentId: null,
    archived: false,
    mergedIntoId: null,
    ...more,
  } as CategoryView;
}

export function entry(
  note: string | null,
  accountId: string,
  amountMinor: number,
  more: Partial<TransactionView> = {},
): TransactionView {
  return {
    id: `${String(note)}-${String(amountMinor)}`,
    kind: amountMinor < 0 ? 'expense' : 'income',
    note,
    categoryId: 'food',
    billId: null,
    reversedById: null,
    postings: [
      { accountId, amount: money(amountMinor, 'USD'), systemRole: null },
      {
        accountId: 'system',
        amount: money(-amountMinor, 'USD'),
        systemRole: 'expenses',
      },
    ],
    ...more,
  } as TransactionView;
}

export function context(more: Partial<PanelContext> = {}): PanelContext {
  return {
    accounts: [account('main'), account('card'), account('euro', 'EUR')],
    categories: [category('food'), category('fun'), category('pay', 'income')],
    recents: [],
    payees: [],
    lastUsed: {},
    today: '2026-03-10',
    now: null,
    intoAccountId: null,
    locale: 'en',
    ...more,
  };
}
