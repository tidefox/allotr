import { localDate, money, type TransactionView } from '@allotr/shared';
import { describe, expect, it } from 'vitest';
import { linkCandidates, parseBillAmount, parseRate } from './bill-draft.ts';

describe('parseBillAmount', () => {
  it('reads an amount in the locale', () => {
    expect(parseBillAmount('1.234,50', 'EUR', 'de-DE')).toEqual({
      ok: true,
      amount: money(123_450, 'EUR'),
    });
  });

  it('names what is wrong', () => {
    expect(parseBillAmount(' ', 'USD', 'en-US')).toEqual({
      ok: false,
      error: 'required',
    });
    expect(parseBillAmount('abc', 'USD', 'en-US')).toMatchObject({
      error: 'invalid',
    });
    expect(parseBillAmount('1.234', 'USD', 'en-US')).toMatchObject({
      error: 'decimals',
    });
    expect(parseBillAmount('0', 'USD', 'en-US')).toMatchObject({
      error: 'positive',
    });
    expect(parseBillAmount('-5', 'USD', 'en-US')).toMatchObject({
      ok: false,
    });
  });
});

describe('parseRate', () => {
  it('accepts a dot or a comma', () => {
    expect(parseRate('1.0856')).toBe('1.0856');
    expect(parseRate(' 0,92 ')).toBe('0.92');
    expect(parseRate('12')).toBe('12');
  });

  it('refuses zero, signs and text', () => {
    expect(parseRate('0')).toBeNull();
    expect(parseRate('0.000')).toBeNull();
    expect(parseRate('-1')).toBeNull();
    expect(parseRate('1e3')).toBeNull();
    expect(parseRate('')).toBeNull();
  });
});

describe('linkCandidates', () => {
  const entry = (
    id: string,
    postings: [string, number][],
    more: Partial<TransactionView> = {},
  ): TransactionView => ({
    id,
    kind: 'expense',
    occurredOn: localDate('2026-03-18'),
    occurredTime: null,
    createdAt: '2026-03-18T09:00:00.000Z',
    sortRank: 'V',
    source: 'api',
    categoryId: null,
    note: null,
    payee: null,
    funding: 'own',
    postings: postings.map(([accountId, minor]) => ({
      accountId,
      systemRole: null,
      amount: money(minor, 'USD'),
      categoryId: null,
    })),
    reversesId: null,
    reversedById: null,
    restoredById: null,
    replacesId: null,
    replacedById: null,
    impliedRate: null,
    budgetSwitch: null,
    tagIds: [],
    billId: null,
    billName: null,
    withdrawalLinks: [],
    ...more,
  });

  it("keeps entries in effect that took money from the bill's account", () => {
    const paid = entry('paid', [
      ['cards', -30000],
      ['expenses', 30000],
    ]);
    const funded = entry('funded', [
      ['main', -30000],
      ['cards', 30000],
    ]);
    const undone = entry(
      'undone',
      [
        ['cards', -1200],
        ['expenses', 1200],
      ],
      { reversedById: 'undo' },
    );
    const undo = entry(
      'undo',
      [
        ['cards', 1200],
        ['expenses', -1200],
      ],
      { reversesId: 'undone' },
    );
    const taken = entry('taken', [
      ['cards', -500],
      ['expenses', 500],
    ]);
    expect(
      linkCandidates(
        [paid, funded, undone, undo, taken],
        'cards',
        new Set(['taken']),
      ),
    ).toEqual([{ entry: paid, took: money(30000, 'USD') }]);
  });
});
