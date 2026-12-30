import type { PayeeView } from '@allotr/shared';
import { describe, expect, it } from 'vitest';
import { payeeCategory, payeeNamed, payeeSuggestions } from './model.ts';

const payee = (name: string, more: Partial<PayeeView> = {}): PayeeView => ({
  id: name,
  name,
  expenseCategoryId: null,
  incomeCategoryId: null,
  lastExpenseCategoryId: null,
  lastIncomeCategoryId: null,
  archived: false,
  inUse: true,
  ...more,
});

const payees = [
  payee('Corner Cafe'),
  payee('Green Market'),
  payee('Old Kiosk', { archived: true }),
];

describe('payees in the forms', () => {
  it('finds a payee however the name is spelled', () => {
    expect(payeeNamed(payees, '  corner   CAFE ')?.id).toBe('Corner Cafe');
    expect(payeeNamed(payees, 'corner')).toBeUndefined();
    expect(payeeNamed(payees, ' ')).toBeUndefined();
  });

  it('offers payees by the start of a word, not archived ones', () => {
    const names = (typed: string) =>
      payeeSuggestions(payees, typed, 6).map((p) => p.name);
    expect(names('')).toEqual(['Corner Cafe', 'Green Market']);
    expect(names('mar')).toEqual(['Green Market']);
    expect(names('old')).toEqual([]);
    expect(names('corner cafe')).toEqual([]);
  });

  it('brings the default category, else the last used one', () => {
    const usable = new Set(['food', 'fun']);
    const of = (more: Partial<PayeeView>) =>
      payeeCategory(payee('p', more), 'expense', usable);
    expect(
      of({ expenseCategoryId: 'food', lastExpenseCategoryId: 'fun' }),
    ).toBe('food');
    expect(of({ lastExpenseCategoryId: 'fun' })).toBe('fun');
    expect(
      of({ expenseCategoryId: 'gone', lastExpenseCategoryId: 'fun' }),
    ).toBe('fun');
    expect(of({})).toBeUndefined();
    expect(
      payeeCategory(
        payee('p', { incomeCategoryId: 'food' }),
        'expense',
        usable,
      ),
    ).toBeUndefined();
  });
});
