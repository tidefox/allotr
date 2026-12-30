import { describe, expect, it } from 'vitest';
import { localDate, type AccountView } from '@allotr/shared';
import {
  autoRefusal,
  newRecurringDraft,
  nextMonthly,
  recurringName,
  toRecurringBody,
} from './recurring-model.ts';

const accounts = [
  { id: 'e', name: 'Everyday', budgetGroup: 'on', currency: 'EUR' },
  { id: 's', name: 'Rainy day', budgetGroup: 'off', currency: 'EUR' },
  { id: 'd', name: 'Dollars', budgetGroup: 'off', currency: 'USD' },
] as unknown as AccountView[];
const today = localDate('2026-03-10');
const draft = newRecurringDraft(accounts, today);

describe('the repeating entry form', () => {
  it('starts as a reminded monthly income into the spending account', () => {
    expect(draft).toMatchObject({
      kind: 'income',
      accountId: 'e',
      toAccountId: 's',
      mode: 'remind',
      repeat: 'month',
      first: '2026-03-10',
    });
  });

  it('asks for what arrives between two currencies, and refuses auto', () => {
    const crossed = {
      ...draft,
      kind: 'transfer' as const,
      toAccountId: 'd',
      amount: '100',
    };
    expect(toRecurringBody(crossed, accounts, 'en')).toEqual({
      ok: false,
      errors: { received: 'required' },
    });
    expect(autoRefusal(crossed, accounts, [])).toBe('currencies');
    expect(
      toRecurringBody({ ...crossed, received: '108' }, accounts, 'en'),
    ).toMatchObject({
      ok: true,
      body: { received: { amountMinor: 10_800, currency: 'USD' } },
    });
  });

  it('needs a category for an income and two accounts for a transfer', () => {
    expect(toRecurringBody({ ...draft, amount: '5' }, accounts, 'en')).toEqual({
      ok: false,
      errors: { categoryId: 'category' },
    });
    expect(
      toRecurringBody(
        { ...draft, kind: 'transfer', toAccountId: 'e', amount: '5' },
        accounts,
        'en',
      ),
    ).toEqual({ ok: false, errors: { toAccountId: 'same' } });
  });

  it('repeats monthly from the next such day, keeping to short months', () => {
    expect(nextMonthly(localDate('2026-03-05'), today)).toBe('2026-04-05');
    expect(nextMonthly(localDate('2025-12-15'), today)).toBe('2026-03-15');
    expect(nextMonthly(localDate('2026-01-31'), today)).toBe('2026-03-31');
    expect(nextMonthly(localDate('2026-03-31'), today)).toBe('2026-04-30');
  });

  it('is called by its note, its payee, or what it is made of', () => {
    const item = {
      kind: 'transfer' as const,
      note: null,
      payee: null,
      categoryId: null,
      accountId: 'e',
      toAccountId: 's',
    };
    expect(recurringName(item, accounts, [])).toBe('Everyday → Rainy day');
    expect(recurringName({ ...item, note: 'Jar' }, accounts, [])).toBe('Jar');
  });
});
