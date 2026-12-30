import type { LocalDate } from '@allotr/shared';
import { describe, expect, it } from 'vitest';
import type { QuickEntryDraft } from '@/features/quick-entry/draft';
import { account, entry } from '@/features/quick-entry/fixtures';
import {
  sidesOfDraft,
  sidesOfEntry,
  unsettledBy,
  unsettledByNew,
} from './reconciled.ts';

const reconciled = (id: string, on: string) =>
  account(id, 'USD', { lastReconciledOn: on as LocalDate });
const accounts = [
  reconciled('bank', '2026-03-10'),
  reconciled('cash', '2026-03-20'),
  account('card'),
];
const base: QuickEntryDraft = {
  kind: 'expense',
  amount: '12.50',
  accountId: 'bank',
  toAccountId: '',
  received: '',
  foreign: '',
  foreignCurrency: '',
  categoryId: 'food',
  lines: [],
  tagIds: [],
  note: 'Lunch',
  payee: '',
  occurredOn: '2026-03-05',
  occurredTime: '',
  funding: 'own',
};
const changed = (
  from: Partial<QuickEntryDraft>,
  to: Partial<QuickEntryDraft>,
) =>
  unsettledBy(
    accounts,
    sidesOfDraft({ ...base, ...from }),
    sidesOfDraft({ ...base, ...from, ...to }),
  ).map((a) => a.id);

describe('accounts a change puts off their reconciled balance', () => {
  it('names the account when the amount changes on or before that day', () => {
    expect(changed({}, { amount: '13' })).toEqual(['bank']);
    expect(changed({ occurredOn: '2026-03-10' }, { amount: '13' })).toEqual([
      'bank',
    ]);
  });

  it('says nothing for a note, a category or a move within the same span', () => {
    expect(changed({}, { note: 'Dinner', categoryId: 'fun' })).toEqual([]);
    expect(changed({}, { occurredOn: '2026-03-01' })).toEqual([]);
  });

  it('says nothing for later entries or accounts never reconciled', () => {
    expect(changed({ occurredOn: '2026-03-11' }, { amount: '13' })).toEqual([]);
    expect(changed({ accountId: 'card' }, { amount: '13' })).toEqual([]);
  });

  it('names the account when the date crosses that day, either way', () => {
    expect(changed({}, { occurredOn: '2026-03-12' })).toEqual(['bank']);
    expect(
      changed({ occurredOn: '2026-03-12' }, { occurredOn: '2026-03-05' }),
    ).toEqual(['bank']);
  });

  it('names both accounts when the entry moves or is a transfer', () => {
    expect(changed({}, { accountId: 'cash' })).toEqual(['bank', 'cash']);
    expect(
      changed({ kind: 'transfer', toAccountId: 'cash' }, { amount: '20' }),
    ).toEqual(['bank', 'cash']);
  });

  it('waits for a whole date', () => {
    expect(changed({}, { occurredOn: '2026-03' })).toEqual([]);
  });

  it('counts a delete', () => {
    const spent = entry('Lunch', 'bank', -1_250, {
      occurredOn: '2026-03-05' as LocalDate,
    });
    expect(
      unsettledBy(accounts, sidesOfEntry(spent), []).map((a) => a.id),
    ).toEqual(['bank']);
  });
});

describe('accounts a new entry lands behind', () => {
  const added = (draft: Partial<QuickEntryDraft>, today = '2026-03-20') =>
    unsettledByNew(accounts, sidesOfDraft({ ...base, ...draft }), today).map(
      (a) => a.id,
    );

  it('names the account for a day on or before the last reconciled one', () => {
    expect(added({})).toEqual(['bank']);
    expect(added({ occurredOn: '2026-03-10' })).toEqual(['bank']);
    expect(added({ kind: 'transfer', toAccountId: 'cash' })).toEqual([
      'bank',
      'cash',
    ]);
    // Before an amount is typed, too.
    expect(added({ amount: '' })).toEqual(['bank']);
  });

  it('says nothing for a later day or one still being typed', () => {
    expect(added({ occurredOn: '2026-03-11' })).toEqual([]);
    expect(added({ occurredOn: '' })).toEqual([]);
  });

  it('says nothing for today, even when reconciled today', () => {
    expect(added({ occurredOn: '2026-03-10' }, '2026-03-10')).toEqual([]);
  });
});
