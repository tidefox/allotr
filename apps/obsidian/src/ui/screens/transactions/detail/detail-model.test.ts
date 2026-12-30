import {
  money,
  type AccountView,
  type CategoryView,
  type LocalDate,
  type TransactionView,
} from '@allotr/shared';
import { describe, expect, it } from 'vitest';
import {
  categoryPath,
  coverLine,
  coverParts,
  entryDetail,
  entryParts,
  isCovered,
  largestOf,
  type CoverLine,
} from './detail-model.ts';

// Made-up accounts, categories and entries.
const usd = (amountMinor: number) => money(amountMinor, 'USD');

const accounts = [
  { id: 'a-everyday', name: 'Everyday' },
  { id: 'a-savings', name: 'Savings' },
] as AccountView[];
const categories = [
  { id: 'c-food', name: 'Food', parentId: null, colour: null, icon: null },
  { id: 'c-cafe', name: 'Cafe', parentId: 'c-food', colour: null, icon: null },
  { id: 'c-fun', name: 'Fun', parentId: null, colour: null, icon: null },
] as CategoryView[];

function entry(overrides: Partial<TransactionView>): TransactionView {
  return {
    id: 'e-1',
    kind: 'expense',
    occurredOn: '2026-03-11' as LocalDate,
    occurredTime: null,
    createdAt: '2026-03-11T09:00:00.000Z',
    sortRank: 'V',
    source: 'api',
    categoryId: 'c-cafe',
    note: 'Corner cafe',
    payee: null,
    funding: 'own',
    postings: [
      {
        accountId: 'a-everyday',
        systemRole: null,
        amount: usd(-450),
        categoryId: null,
      },
      {
        accountId: 'x-expenses',
        systemRole: 'expenses',
        amount: usd(450),
        categoryId: 'c-cafe',
      },
    ],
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
    ...overrides,
  };
}

describe('categoryPath', () => {
  it('shows the parent before the child', () => {
    expect(categoryPath(entry({}), categories)).toBe('Food › Cafe');
  });

  it('shows a top-level category alone', () => {
    expect(categoryPath(entry({ categoryId: 'c-fun' }), categories)).toBe(
      'Fun',
    );
  });

  it('lists the categories of a split', () => {
    const split = entry({
      categoryId: null,
      postings: [
        {
          accountId: 'x',
          systemRole: 'expenses',
          amount: usd(200),
          categoryId: 'c-fun',
        },
        {
          accountId: 'x',
          systemRole: 'expenses',
          amount: usd(250),
          categoryId: 'c-cafe',
        },
      ],
    });
    expect(categoryPath(split, categories)).toBe('Split: Fun, Cafe');
  });

  it('is null without a category', () => {
    expect(
      categoryPath(entry({ categoryId: null, postings: [] }), categories),
    ).toBeNull();
  });
});

describe('entryDetail', () => {
  it('has the payee only when the entry does, not the note', () => {
    const payee = { id: 'p-1', name: 'Corner Cafe' };
    expect(entryDetail(entry({ payee }), accounts, categories).payee).toBe(
      'Corner Cafe',
    );
  });

  it('offers every action on a live expense', () => {
    const model = entryDetail(entry({}), accounts, categories);
    expect(model).toMatchObject({
      payee: null,
      parts: [{ name: 'Food › Cafe', amount: null }],
      sides: [{ role: 'from', name: 'Everyday', received: null }],
      canEdit: true,
      canSplit: true,
      canIou: true,
      canCover: true,
      canDelete: true,
      canRestore: false,
    });
    expect(model.row.amount).toEqual(usd(-450));
  });

  it('does not split an income or a transfer', () => {
    const income = entry({
      kind: 'income',
      postings: [
        {
          accountId: 'a-everyday',
          systemRole: null,
          amount: usd(900),
          categoryId: null,
        },
      ],
    });
    expect(entryDetail(income, accounts, categories)).toMatchObject({
      canEdit: true,
      canSplit: true,
      canIou: false,
      canCover: false,
    });
    const transfer = entry({
      kind: 'transfer',
      categoryId: null,
      postings: [
        {
          accountId: 'a-everyday',
          systemRole: null,
          amount: usd(-100),
          categoryId: null,
        },
        {
          accountId: 'a-savings',
          systemRole: null,
          amount: usd(100),
          categoryId: null,
        },
      ],
    });
    const model = entryDetail(transfer, accounts, categories);
    expect(model.canSplit).toBe(false);
    expect(model.canIou).toBe(false);
    expect(model.canEdit).toBe(true);
    expect(model.sides).toEqual([
      { role: 'from', name: 'Everyday', received: null },
      { role: 'to', name: 'Savings', received: null },
    ]);
  });

  it('offers restore, not the rest, on a deleted entry', () => {
    const model = entryDetail(
      entry({ reversedById: 'e-2' }),
      accounts,
      categories,
    );
    expect(model).toMatchObject({
      deleted: true,
      canEdit: false,
      canDelete: false,
      canCover: false,
      canRestore: true,
    });
  });

  it('offers no restore once the entry was brought back', () => {
    const model = entryDetail(
      entry({ reversedById: 'e-2', restoredById: 'e-3' }),
      accounts,
      categories,
    );
    expect(model.canRestore).toBe(false);
  });

  it('treats an older version as history only', () => {
    const model = entryDetail(
      entry({ replacedById: 'e-9' }),
      accounts,
      categories,
    );
    expect(model).toMatchObject({
      superseded: true,
      canEdit: false,
      canDelete: false,
    });
  });

  it('flags an edited entry', () => {
    expect(
      entryDetail(entry({ replacesId: 'e-0' }), accounts, categories).edited,
    ).toBe(true);
  });

  it('cannot delete or edit an undo', () => {
    const undo = entry({ kind: 'reversal', reversesId: 'e-0' });
    expect(entryDetail(undo, accounts, categories)).toMatchObject({
      canEdit: false,
      canDelete: false,
      canRestore: false,
    });
  });
});

describe('entryParts', () => {
  const lines = (sign: 1 | -1) =>
    [
      [200, 'c-fun'],
      [250, 'c-cafe'],
    ].map(([minor, categoryId]) => ({
      accountId: 'x',
      systemRole: 'expenses' as const,
      amount: usd(sign * Number(minor)),
      categoryId: String(categoryId),
    }));
  const own = (minor: number, currency = 'USD') => ({
    accountId: 'a-everyday',
    systemRole: null,
    amount: money(minor, currency),
    categoryId: null,
  });

  it('names each line of a split with its amount', () => {
    const expected = [
      { name: 'Fun', amount: usd(200) },
      { name: 'Food › Cafe', amount: usd(250) },
    ];
    const spent = entry({
      categoryId: null,
      postings: [own(-450), ...lines(1)],
    });
    expect(entryParts(spent, categories)).toEqual(expected);
    // An income books its lines the other way round; it reads the same.
    const got = entry({
      kind: 'income',
      categoryId: null,
      postings: [own(450), ...lines(-1)],
    });
    expect(entryParts(got, categories)).toEqual(expected);
  });

  it('gives the price when it was in another currency', () => {
    const abroad = entry({
      postings: [own(-400, 'EUR'), ...lines(1).slice(1)],
    });
    expect(entryParts(abroad, categories)).toEqual([
      { name: 'Food › Cafe', amount: usd(250) },
    ]);
  });
});

describe('largestOf', () => {
  it('compares only amounts in the currency of the open entry', () => {
    const eur = money(-99900, 'EUR');
    expect(
      largestOf(usd(-450), [
        { amount: usd(-900) },
        { amount: eur },
        { amount: null },
      ]),
    ).toBe(900);
    expect(largestOf(null, [])).toBe(0);
  });
});

const line = (overrides: Partial<CoverLine>): CoverLine => ({
  budgetId: 'b-food',
  budgetName: 'Food',
  loan: false,
  amount: usd(450),
  own: usd(450),
  covers: [],
  uncovered: usd(0),
  overridden: false,
  leftAfter: usd(5000),
  ...overrides,
});

describe('cover helpers', () => {
  it('is not covered when the own budget paid everything', () => {
    expect(isCovered(line({}))).toBe(false);
  });

  it('is covered when another source paid, or something is left over', () => {
    const paid = line({
      own: usd(100),
      covers: [{ source: 'buffer', name: 'Buffer', amount: usd(350) }],
    });
    expect(isCovered(paid)).toBe(true);
    expect(coverParts(paid)).toHaveLength(1);
    expect(isCovered(line({ uncovered: usd(50) }))).toBe(true);
    expect(isCovered(line({ overridden: true }))).toBe(true);
  });

  it('keeps only sources that paid something', () => {
    const idle = line({
      covers: [{ source: 'buffer', name: 'Buffer', amount: usd(0) }],
    });
    expect(coverParts(idle)).toEqual([]);
  });

  it('picks the first line with cover for the cover sheet', () => {
    const short = line({ uncovered: usd(50) });
    expect(coverLine([line({}), short])).toBe(short);
    expect(coverLine([line({})])).toBeUndefined();
    expect(coverLine(undefined)).toBeUndefined();
  });
});
