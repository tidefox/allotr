import { money } from '@allotr/shared';
import { describe, expect, it } from 'vitest';
import { account, category, entry } from './fixtures.ts';
import { recentPayees, suggestionsFor, usualFor } from './recents.ts';

const accounts = [
  account('main'),
  account('card'),
  account('old', 'USD', { archived: true }),
];
const categories = [category('food'), category('pay', 'income')];

describe('recentPayees', () => {
  it('keeps the latest entry of each payee, whatever its spelling', () => {
    const recents = recentPayees(
      [
        entry('Corner Shop', 'card', -500),
        entry('corner  shop', 'main', -900),
        entry('Bakery', 'main', -300),
      ],
      'expense',
      accounts,
      categories,
    );
    expect(recents.map(({ note, accountId }) => [note, accountId])).toEqual([
      ['Corner Shop', 'card'],
      ['Bakery', 'main'],
    ]);
    expect(recents[0]?.amount).toEqual(money(500, 'USD'));
  });

  it('leaves out undone entries, paid bills, other kinds and blank notes', () => {
    const recents = recentPayees(
      [
        entry('Undone', 'main', -1, { reversedById: 'x' }),
        entry('Internet', 'main', -2, { billId: 'bill' }),
        entry('Salary', 'main', 3),
        entry('  ', 'main', -4),
        entry(null, 'main', -5),
      ],
      'expense',
      accounts,
      categories,
    );
    expect(recents).toEqual([]);
  });

  it('does not suggest an archived account or a category that is gone', () => {
    const [recent] = recentPayees(
      [entry('Kiosk', 'old', -100, { categoryId: 'merged' })],
      'expense',
      accounts,
      categories,
    );
    expect(recent).toMatchObject({ accountId: null, categoryId: null });
  });

  it('knows both sides of a transfer', () => {
    const [recent] = recentPayees(
      [
        entry('Card payment', 'main', -100, {
          kind: 'transfer',
          categoryId: null,
          postings: [
            {
              accountId: 'main',
              amount: money(-100, 'USD'),
              systemRole: null,
            },
            { accountId: 'card', amount: money(100, 'USD'), systemRole: null },
          ] as never,
        }),
      ],
      'transfer',
      accounts,
      categories,
    );
    expect(recent).toMatchObject({ accountId: 'main', toAccountId: 'card' });
  });
});

describe('usualFor and suggestionsFor', () => {
  const recents = recentPayees(
    ['Green Market', 'Market Hall', 'Cinema', 'A', 'B', 'C', 'D'].map((note) =>
      entry(note, 'main', -100),
    ),
    'expense',
    accounts,
    categories,
  );
  const options = [
    { id: 'gro', label: 'Food / Marketing' },
    { id: 'cin', label: 'Fun' },
  ];
  const names = (note: string) =>
    suggestionsFor(note, recents, options).map((s) =>
      s.type === 'payee' ? s.recent.note : `#${s.id}`,
    );

  it('finds a payee only by its whole name', () => {
    expect(usualFor(' green  MARKET ', recents)?.note).toBe('Green Market');
    expect(usualFor('green', recents)).toBeUndefined();
    expect(usualFor('', recents)).toBeUndefined();
  });

  it('offers the six latest before anything is typed', () => {
    expect(names('')).toHaveLength(6);
  });

  it('matches the start of any word, payees before categories', () => {
    expect(names('mar')).toEqual(['Green Market', 'Market Hall', '#gro']);
    expect(names('ket')).toEqual([]);
  });

  it('offers nothing once the payee is typed in full', () => {
    expect(names('cinema')).toEqual([]);
  });
});
