import { money } from '@allotr/shared';
import { describe, expect, it } from 'vitest';
import { account, category, entry } from './fixtures.ts';
import {
  categoryChips,
  gridCategories,
  recentNotes,
  suggestionsFor,
  usualFor,
} from './recents.ts';

const accounts = [
  account('main'),
  account('card'),
  account('old', 'USD', { archived: true }),
];
const categories = [category('food'), category('pay', 'income')];

describe('recentNotes', () => {
  it('keeps the latest entry of each payee, whatever its spelling', () => {
    const recents = recentNotes(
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
    const recents = recentNotes(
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
    const [recent] = recentNotes(
      [entry('Kiosk', 'old', -100, { categoryId: 'merged' })],
      'expense',
      accounts,
      categories,
    );
    expect(recent).toMatchObject({ accountId: null, categoryId: null });
  });

  it('knows both sides of a transfer', () => {
    const [recent] = recentNotes(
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
  const recents = recentNotes(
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
      s.type === 'note' ? s.recent.note : `#${s.id}`,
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

describe('categoryChips', () => {
  const options = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((id) => ({
    id,
  }));
  const used = (...ids: string[]) =>
    ids.map((categoryId) => entry('x', 'main', -100, { categoryId }));

  it('puts the last used first, then the most used, ties by latest use', () => {
    expect(
      categoryChips(used('a', 'b', 'c', 'c', 'd'), 'expense', options, 'd'),
    ).toEqual(['d', 'c', 'a', 'b']);
  });

  it('offers six at most', () => {
    expect(
      categoryChips(
        used('a', 'b', 'c', 'd', 'e', 'f', 'g'),
        'expense',
        options,
        'h',
      ),
    ).toEqual(['h', 'a', 'b', 'c', 'd', 'e']);
  });

  it('leaves out what cannot be chosen, undone entries and paid bills', () => {
    expect(
      categoryChips(
        [
          ...used('gone'),
          entry('x', 'main', -1, { categoryId: 'a', reversedById: 'r' }),
          entry('x', 'main', -1, { categoryId: 'b', billId: 'bill' }),
          entry('x', 'main', 1, { categoryId: 'c' }),
        ],
        'expense',
        options,
        'merged',
      ),
    ).toEqual([]);
  });

  it('has none for a transfer', () => {
    expect(categoryChips(used('a'), 'transfer', options, 'a')).toEqual([]);
  });

  it('stands in for the recent notes until something is typed', () => {
    const recents = recentNotes(
      [entry('Cinema', 'main', -100)],
      'expense',
      accounts,
      categories,
    );
    const shown = (note: string, chips?: readonly string[]) =>
      suggestionsFor(note, recents, [{ id: 'a', label: 'Fun' }], chips).map(
        (s) => (s.type === 'note' ? s.recent.note : `#${s.id}`),
      );
    expect(shown('', ['a'])).toEqual(['#a']);
    expect(shown('', [])).toEqual([]);
    expect(shown('')).toEqual(['Cinema']);
    expect(shown('cin', ['a'])).toEqual(['Cinema']);
  });
});

describe('gridCategories', () => {
  const all = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

  it('puts the chips first and leaves a cell for the rest', () => {
    expect(gridCategories(['c', 'a'], all, '')).toEqual({
      ids: ['c', 'a', 'b', 'd', 'e'],
      more: true,
    });
  });

  it('shows six when there are no others', () => {
    expect(gridCategories([], all.slice(0, 6), '')).toEqual({
      ids: all.slice(0, 6),
      more: false,
    });
  });

  it('always has the chosen one', () => {
    expect(gridCategories(['c'], all, 'h').ids).toEqual([
      'c',
      'a',
      'b',
      'd',
      'h',
    ]);
    expect(gridCategories(['c'], all, 'a').ids).toContain('e');
  });

  it('gives way to matches of what is typed', () => {
    expect(gridCategories(['c'], all, 'h', 3)).toEqual({
      ids: ['c', 'h'],
      more: true,
    });
  });

  it('is empty without categories', () => {
    expect(gridCategories(['gone'], [], '')).toEqual({ ids: [], more: false });
  });
});
