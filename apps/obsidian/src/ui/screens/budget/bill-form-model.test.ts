import { describe, expect, it } from 'vitest';
import { localDate, type AccountView } from '@allotr/shared';
import {
  dayChoices,
  defaultBillAccount,
  scheduleDraftOf,
  toBillBody,
  toSchedule,
  type BillDraft,
} from './bill-form-model.ts';

const account = (id: string, patch: Partial<AccountView> = {}) =>
  ({
    id,
    name: id,
    currency: 'USD',
    archived: false,
    budgetGroup: 'on',
    ...patch,
  }) as AccountView;

const accounts = [
  account('off', { budgetGroup: 'off' }),
  account('main'),
  account('old', { archived: true }),
];
const draft: BillDraft = {
  name: ' Rent ',
  accountId: 'main',
  amount: '120.50',
  repeat: 'month',
  every: '2',
  unit: 'month',
  first: '2026-11-05',
  typing: false,
  day: null,
  categoryId: '',
  priceCurrency: '',
  price: '',
  active: true,
};

describe('toBillBody', () => {
  it('builds the body', () => {
    const result = toBillBody(draft, accounts, 'en');
    expect(result).toEqual({
      ok: true,
      price: null,
      body: {
        name: 'Rent',
        accountId: 'main',
        amount: { amountMinor: 12050, currency: 'USD' },
        schedule: { unit: 'month', every: 1, first: '2026-11-05' },
      },
    });
  });
  it('adds the category when chosen', () => {
    const result = toBillBody({ ...draft, categoryId: 'c1' }, accounts, 'en');
    expect(result.ok && result.body.categoryId).toBe('c1');
  });
  it('places errors next to fields', () => {
    const result = toBillBody(
      { ...draft, name: ' ', accountId: '', amount: '' },
      accounts,
      'en',
    );
    expect(result).toEqual({
      ok: false,
      errors: { name: 'required', accountId: 'account', amount: 'required' },
    });
  });
  it('refuses a zero amount', () => {
    const result = toBillBody({ ...draft, amount: '0' }, accounts, 'en');
    expect(result.ok).toBe(false);
  });
});

describe('defaultBillAccount', () => {
  it('prefers an open on-budget account', () => {
    expect(defaultBillAccount(accounts)).toBe('main');
  });
  it('is empty without accounts', () => {
    expect(defaultBillAccount([])).toBe('');
  });

  it('prices a bill in another currency', () => {
    const r = toBillBody(
      { ...draft, priceCurrency: 'EUR', price: '9.99' },
      accounts,
      'en',
    );
    expect(r.ok && r.price).toMatchObject({ amountMinor: 999 });
  });

  it('rejects a price in the account currency', () => {
    const r = toBillBody(
      { ...draft, priceCurrency: 'USD', price: '9.99' },
      accounts,
      'en',
    );
    expect(!r.ok && r.errors.price).toBe('same');
  });
});

describe('schedules', () => {
  const read = (patch: Partial<BillDraft>) =>
    toSchedule({ ...draft, ...patch });

  it('reads the named and custom rhythms', () => {
    expect(read({ repeat: 'fortnight' })).toEqual({
      ok: true,
      schedule: { unit: 'week', every: 2, first: '2026-11-05' },
    });
    expect(read({ repeat: 'custom', every: '6', unit: 'week' })).toEqual({
      ok: true,
      schedule: { unit: 'week', every: 6, first: '2026-11-05' },
    });
  });

  it('places the errors', () => {
    expect(
      read({ repeat: 'custom', every: '11', unit: 'year', first: 'soon' }),
    ).toEqual({ ok: false, errors: { every: 'every', first: 'date' } });
  });

  it('offers later days for the last day of a short month', () => {
    const short = { ...draft, first: '2027-04-30' };
    expect(dayChoices(short)).toEqual([30, 31]);
    expect(dayChoices(draft)).toEqual([]);
    expect(dayChoices({ ...short, repeat: 'week' })).toEqual([]);
    expect(toSchedule({ ...short, day: 31 })).toMatchObject({
      schedule: { first: '2027-04-30', day: 31 },
    });
  });

  it('reads a saved schedule back into the fields', () => {
    expect(
      scheduleDraftOf(
        { unit: 'month', every: 3, day: 15, anchor: null },
        localDate('2027-02-15'),
      ),
    ).toMatchObject({ repeat: 'quarter', first: '2027-02-15', day: 15 });
    expect(
      scheduleDraftOf({ unit: 'month', every: 2, day: 15, anchor: null }, null),
    ).toMatchObject({ repeat: 'custom', every: '2', first: '' });
  });
});
