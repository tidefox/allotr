import type { TransactionView } from '@allotr/shared';
import { describe, expect, it } from 'vitest';
import { toBody } from '@/features/quick-entry/draft';
import { categoryTitle } from '@/lib/entry-categories';
import {
  entryCategoryLabel,
  entryCategoryShort,
} from '@/screens/transactions/list-model';
import { draftFromEntry } from './edit-draft.ts';

// A balance adjustment has no category (ADR 0043): it is named by what it
// is, and its edit may be saved without one. Figures are made up.

const usd = (amountMinor: number) => ({ amountMinor, currency: 'USD' });

const entry = {
  kind: 'expense',
  adjustment: true,
  occurredOn: '2026-03-15',
  occurredTime: null,
  categoryId: null,
  note: null,
  funding: 'own',
  tagIds: [],
  postings: [
    { accountId: 'a', systemRole: null, amount: usd(-500), categoryId: null },
    {
      accountId: 'e',
      systemRole: 'expenses',
      amount: usd(500),
      categoryId: null,
    },
  ],
} as unknown as TransactionView & { kind: 'expense' };

const context = {
  accounts: [{ id: 'a', currency: 'USD' }],
  locale: 'en',
} as unknown as Parameters<typeof toBody>[1];

describe('a balance adjustment', () => {
  it('is named as one', () => {
    expect(categoryTitle(entry, new Map())).toBe('Balance adjustment');
  });

  it('has a form short enough for the list column', () => {
    expect(entryCategoryShort(entry, [])).toBe('Adjustment');
    expect(entryCategoryLabel(entry, [])).toBe('Balance adjustment');
  });

  it('is saved without a category', () => {
    const result = toBody(draftFromEntry(entry, 'en'), context);
    expect(result.ok).toBe(true);
    expect(result.ok && 'categoryId' in result.body).toBe(false);
  });
});
