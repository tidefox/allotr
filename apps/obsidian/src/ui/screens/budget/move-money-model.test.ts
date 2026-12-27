import { currencyCode, type AccountView } from '@allotr/shared';
import { describe, expect, it } from 'vitest';
import { moveAccounts } from './move-money-model.ts';

const account = (id: string, patch: Partial<AccountView> = {}) =>
  ({
    id,
    kind: 'asset',
    archived: false,
    currency: currencyCode('USD'),
    budgetGroup: 'on',
    ...patch,
  }) as AccountView;

const accounts = [
  account('yen', { currency: currencyCode('JPY') }),
  account('savings', { budgetGroup: 'off' }),
  account('daily'),
  account('card', { kind: 'liability' }),
  account('old', { archived: true }),
  account('trips', { budgetGroup: 'off' }),
];
const ids = (ends: Parameters<typeof moveAccounts>[1]) => {
  const { from, to } = moveAccounts(accounts, ends);
  return { from: from.map((a) => a.id), to: to.map((a) => a.id) };
};

describe('moveAccounts', () => {
  it('fills a goal from daily money in the same currency first', () => {
    expect(ids({ into: ['trips'] })).toEqual({
      from: ['daily', 'savings', 'yen'],
      to: ['trips'],
    });
  });
  it('moves out of a pool to another pool first', () => {
    expect(ids({ outOf: ['daily', 'yen'] })).toEqual({
      from: ['daily', 'yen'],
      to: ['savings', 'trips', 'daily', 'yen'],
    });
  });
  it('does not offer to move to the only account it can come from', () => {
    expect(ids({ outOf: ['daily'] }).to).toEqual(['savings', 'trips', 'yen']);
  });
  it('offers nothing when the pool holds no account', () => {
    expect(ids({ outOf: [] }).from).toEqual([]);
  });
});
