import {
  localDate,
  money,
  type AccountView,
  type CategoryView,
  type TransactionListView,
} from '@allotr/shared';
import { describe, expect, it } from 'vitest';
import {
  amountWidth,
  entryCategoryLabel,
  entryCategoryShort,
  groupTotal,
  sections,
  signTone,
  summaryLines,
  summaryParts,
  txRows,
} from './list-model.ts';

// Made-up accounts, categories and entries.
const usd = (amountMinor: number) => money(amountMinor, 'USD');

const accounts = [
  { id: 'a-everyday', name: 'Everyday' },
  { id: 'a-savings', name: 'Savings' },
] as AccountView[];
const categories = [
  { id: 'c-food', name: 'Food', parentId: null, colour: null, icon: null },
  { id: 'c-cafe', name: 'Cafés', parentId: 'c-food', colour: null, icon: null },
  { id: 'c-fun', name: 'Fun', parentId: null, colour: null, icon: null },
] as CategoryView[];

function entry(
  overrides: Record<string, unknown>,
): TransactionListView['transactions'][number] {
  return {
    id: 'e-1',
    kind: 'expense',
    occurredOn: '2026-03-11',
    occurredTime: null,
    createdAt: '2026-03-11T09:00:00.000Z',
    sortRank: 'V',
    source: 'api',
    categoryId: null,
    note: null,
    postings: [],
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
    groupKeys: [],
    withdrawalLinks: [],
    ...overrides,
  } as unknown as TransactionListView['transactions'][number];
}

const own = (amountMinor: number) => ({
  accountId: 'a-everyday',
  systemRole: null,
  amount: usd(-amountMinor),
  categoryId: null,
});
const balancing = (amountMinor: number, categoryId: string | null = null) => ({
  accountId: 'sys',
  systemRole: 'expenses' as const,
  amount: usd(amountMinor),
  categoryId,
});
const spend = (amountMinor: number) => [
  own(amountMinor),
  balancing(amountMinor),
];

const entries = [
  entry({
    id: 'e-3',
    occurredOn: '2026-03-12',
    occurredTime: '08:30:00',
    categoryId: 'c-cafe',
    note: 'Corner cafe',
    groupKeys: ['c-cafe'],
    postings: spend(450),
  }),
  entry({
    id: 'e-2',
    occurredOn: '2026-03-11',
    categoryId: 'c-fun',
    groupKeys: ['c-fun'],
    postings: spend(1200),
  }),
  entry({
    id: 'e-1',
    occurredOn: '2026-03-11',
    categoryId: 'c-cafe',
    note: 'Beans',
    groupKeys: ['c-cafe'],
    billId: 'bill-1',
    billName: 'Coffee club',
    postings: spend(900),
  }),
];

const totals = (spent: number, income: number, count: number) => ({
  count,
  byCurrency: [
    {
      spent: usd(spent),
      income: usd(income),
      net: usd(income - spent),
    },
  ],
});

describe('txRows', () => {
  it('titles a row by its payee, with the note beside it', () => {
    const paid = entries.map((e) =>
      e.id === 'e-3'
        ? { ...e, payee: { id: 'p-1', name: 'Corner Cafe Ltd' } }
        : e,
    );
    expect(txRows(paid, accounts, categories)[0]).toMatchObject({
      title: 'Corner Cafe Ltd',
      detail: 'Corner cafe',
    });
  });

  it('shows parent › category, the title and the time', () => {
    const [first, second] = txRows(entries, accounts, categories);
    expect(first).toMatchObject({
      title: 'Corner cafe',
      category: 'Food › Cafés',
      account: 'Everyday',
      time: '08:30',
    });
    expect(second).toMatchObject({ title: 'Fun', category: 'Fun', time: null });
    // The list has room for the category's own name only.
    expect([first?.categoryShort, second?.categoryShort]).toEqual([
      'Cafés',
      'Fun',
    ]);
  });

  it('labels a split with its categories', () => {
    const split = entry({
      postings: [own(300), balancing(100, 'c-fun'), balancing(200, 'c-cafe')],
    });
    expect(entryCategoryLabel(split, categories)).toBe(
      'Split: Fun, Food › Cafés',
    );
    expect(entryCategoryShort(split, categories)).toBe('Fun +1');
  });
});

describe('deleted entries', () => {
  it('marks the deleted entry, and names it in its undo', () => {
    const gone = entry({
      id: 'e-9',
      categoryId: 'c-fun',
      note: 'Arcade',
      postings: spend(700),
      reversedById: 'e-10',
    });
    const undo = entry({
      id: 'e-10',
      kind: 'reversal',
      postings: spend(-700),
      reversesId: 'e-9',
    });
    const [first, second, third] = txRows(
      [undo, gone, ...entries],
      accounts,
      categories,
    );
    expect(first).toMatchObject({
      title: 'Deleted: Arcade',
      undo: true,
      deleted: false,
    });
    expect(second).toMatchObject({
      title: 'Arcade',
      undo: false,
      deleted: true,
    });
    expect(third).toMatchObject({ undo: false, deleted: false });
  });
});

describe('bill tag', () => {
  it('names the bill an entry settled', () => {
    const rows = txRows(entries, accounts, categories);
    expect(rows.map((r) => r.bill)).toEqual([null, null, 'Coffee club']);
  });
});

describe('link tag', () => {
  const amount = { amountMinor: 3000, currency: 'USD' };
  const link = (valid: boolean) => ({
    id: 'l1',
    withdrawalId: 'w1',
    expenseId: 'e1',
    amount,
    valid,
    reason: valid ? null : 'expense_undone',
  });
  it('marks the end of a link that counts, and only that', () => {
    const rows = txRows(
      [
        entry({ id: 'e1', kind: 'expense', withdrawalLinks: [link(true)] }),
        entry({ id: 'w1', kind: 'transfer', withdrawalLinks: [link(true)] }),
        entry({ id: 'e1', kind: 'expense', withdrawalLinks: [link(false)] }),
        entry({ id: 'x', kind: 'expense' }),
      ],
      accounts,
      categories,
    );
    expect(rows.map((r) => r.link)).toEqual([
      'expense',
      'withdrawal',
      null,
      null,
    ]);
  });
});

describe('totals', () => {
  it('describes the server figures without adding anything', () => {
    const text = (parts: ReturnType<typeof summaryParts>) =>
      parts.map((p) =>
        p.valueFirst ? `${p.value} ${p.label}` : `${p.label} ${p.value}`,
      );
    expect(text(summaryParts(totals(2550, 0, 3)))).toEqual([
      '3 entries',
      'spent $25.50',
      'income $0.00',
      'net −$25.50',
    ]);
    expect(text(summaryParts(totals(2550, 10000, 4)))).toEqual([
      '4 entries',
      'spent $25.50',
      'income $100.00',
      'net +$74.50',
    ]);
    expect(groupTotal(totals(450, 0, 1))).toBe('$4.50');
    expect(groupTotal(totals(0, 0, 1))).toBeNull();
  });
});

describe('amountWidth', () => {
  it('is the characters of the widest amount, sign and arrow included', () => {
    const rows = txRows(entries, accounts, categories);
    // −$12.00
    expect(amountWidth(rows)).toBe(7);
    expect(amountWidth([])).toBe(0);
    expect(
      amountWidth(rows.map((r) => ({ ...r, moves: true, amount: usd(1200) }))),
    ).toBe('↔ $12.00'.length);
  });
});

describe('summaryLines', () => {
  it('gives the figures of each currency a line of their own', () => {
    const jpy = (minor: number) => money(minor, 'JPY');
    const both = {
      count: 2,
      byCurrency: [
        ...totals(450, 0, 1).byCurrency,
        { spent: jpy(6300), income: jpy(0), net: jpy(-6300) },
      ],
    };
    const lines = summaryLines(summaryParts(both).slice(1));
    expect(lines.map((line) => line.map((part) => part.value))).toEqual([
      ['$4.50', '$0.00', '−$4.50'],
      ['¥6,300', '¥0', '−¥6,300'],
    ]);
  });
});

describe('signTone', () => {
  it('reads the sign of a server figure', () => {
    expect([signTone(5), signTone(-5), signTone(0)]).toEqual([
      'positive',
      'negative',
      null,
    ]);
  });
});

describe('sections', () => {
  const base = {
    transactions: entries,
    accounts,
    categories,
    locale: 'en',
    sort: 'date-desc' as const,
    groups: [] as TransactionListView['groups'],
    dayTotals: [
      { date: '2026-03-12', net: usd(-450), missingRates: [] },
      { date: '2026-03-11', net: usd(-2100), missingRates: [] },
    ] as unknown as TransactionListView['dayTotals'],
  };

  it('groups by day with the server day nets', () => {
    const days = sections({ ...base, group: 'day' });
    expect(days.map((d) => [d.key, d.rows.length, d.total])).toEqual([
      ['2026-03-12', 1, '−$4.50'],
      ['2026-03-11', 2, '−$21.00'],
    ]);
  });

  it('titles days in lower case and says today and yesterday', () => {
    const titles = (today: string) =>
      sections({ ...base, group: 'day', today: localDate(today) }).map(
        (d) => d.title,
      );
    expect(titles('2026-03-12')).toEqual([
      'today, thu mar 12',
      'yesterday, wed mar 11',
    ]);
    expect(titles('2026-04-01')).toEqual(['thu mar 12', 'wed mar 11']);
    // Another year is named, so a long period reads without a doubt.
    expect(titles('2027-01-02')).toEqual([
      'thu mar 12 2026',
      'wed mar 11 2026',
    ]);
  });

  it('splits today from the date and tones each day by its net', () => {
    const days = sections({
      ...base,
      group: 'day',
      today: localDate('2026-03-12'),
    });
    expect(days.map((d) => [d.heading, d.relative, d.totalTone])).toEqual([
      ['thu mar 12', 'today', 'negative'],
      ['wed mar 11', 'yesterday', 'negative'],
    ]);
    const income = sections({
      ...base,
      group: 'day',
      dayTotals: [
        { date: '2026-03-12', net: usd(900), missingRates: [] },
        { date: '2026-03-11', net: usd(0), missingRates: [] },
      ] as unknown as TransactionListView['dayTotals'],
    });
    expect(income.map((d) => d.totalTone)).toEqual(['positive', null]);
  });

  it('groups by category with the server group figures', () => {
    const groups = [
      { key: 'c-cafe', ...totals(1350, 0, 2) },
      { key: 'c-fun', ...totals(1200, 0, 1) },
    ] as TransactionListView['groups'];
    const byCategory = sections({ ...base, group: 'category', groups });
    expect(byCategory.map((s) => [s.title, s.total, s.rows.length])).toEqual([
      ['Food › Cafés', '$13.50', 2],
      ['Fun', '$12.00', 1],
    ]);
  });

  it('lists a split under each of its categories, as the groups count it', () => {
    const split = entry({
      id: 'e-4',
      groupKeys: ['c-fun', 'c-cafe'],
      postings: [own(300), balancing(100, 'c-fun'), balancing(200, 'c-cafe')],
    });
    const byCategory = sections({
      ...base,
      transactions: [...entries, split],
      group: 'category',
    });
    expect(byCategory.map((s) => [s.title, s.rows.map((r) => r.id)])).toEqual([
      ['Food › Cafés', ['e-3', 'e-1', 'e-4']],
      ['Fun', ['e-2', 'e-4']],
    ]);
  });

  it('files an entry with no category under none, last', () => {
    const plain = entry({ id: 'e-5', groupKeys: [null], postings: spend(5) });
    const byCategory = sections({
      ...base,
      transactions: [plain, ...entries],
      group: 'category',
    });
    expect(byCategory.at(-1)?.title).toBe('no category');
  });

  it('is one flat list when sorted by amount, whatever the day grouping', () => {
    for (const sort of ['amount-desc', 'amount-asc'] as const) {
      const [only, ...rest] = sections({ ...base, group: 'day', sort });
      expect(rest).toEqual([]);
      expect(only?.title).toBeNull();
      expect(only?.rows.map((r) => r.id)).toEqual(['e-3', 'e-2', 'e-1']);
    }
    expect(sections({ ...base, group: 'day', sort: 'date-asc' })).toHaveLength(
      2,
    );
  });

  it('has one headerless section without grouping', () => {
    const [only, ...rest] = sections({ ...base, group: 'none' });
    expect(rest).toEqual([]);
    expect(only?.title).toBeNull();
    expect(only?.rows).toHaveLength(3);
  });
});
