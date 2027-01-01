import {
  currencyCode,
  money,
  type AccountView,
  type CreateTransactionBody,
  type LocalDate,
  type Money,
  type TransactionView,
} from '@allotr/shared';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { toBody } from '@/features/quick-entry/draft';
import { draftFromEntry, isEditable } from './edit-draft.ts';

// Made-up accounts in currencies with 2, 0 and 3 decimals.
const currencies = ['USD', 'JPY', 'BHD', 'EUR'] as const;
// Two USD accounts, so same-currency transfers are covered too.
const accounts: AccountView[] = [...currencies, 'USD2'].map((name) => ({
  id: name.toLowerCase(),
  name,
  kind: 'asset',
  currency: currencyCode(name.slice(0, 3)),
  budgetGroup: 'on',
  balance: money(0, name.slice(0, 3)),
  archived: false,
  createdAt: '2026-01-01T00:00:00.000Z',
  poolId: 'pool-budget',
  lastReconciledOn: null,
  reconcileDue: false,
  colour: null,
  icon: null,
  creditLimit: null,
  creditAvailable: null,
  dueDay: null,
  minPayment: null,
  subtype: null,
  nextDueOn: null,
}));

const neg = (m: Money) => money(-m.amountMinor, m.currency);
const own = (accountId: string, amount: Money) => ({
  accountId,
  systemRole: null,
  amount,
  categoryId: null,
});
const system = (
  role: 'expenses' | 'income' | 'conversion',
  amount: Money,
  categoryId: string | null = null,
  spreadChoice?: boolean,
) => ({
  accountId: `${role}-${amount.currency}`,
  systemRole: role,
  amount,
  categoryId,
  ...(spreadChoice === undefined ? {} : { spreadChoice }),
});

// The postings core builds for a request (packages/core build.ts).
function entryFor(body: CreateTransactionBody): TransactionView {
  const base = {
    id: 't1',
    occurredOn: body.occurredOn ?? '2026-03-14',
    occurredTime: null,
    createdAt: '2026-03-14T10:00:00.000Z',
    sortRank: 'V',
    source: 'api' as const,
    note: body.note ?? null,
    reversesId: null,
    reversedById: null,
    restoredById: null,
    replacesId: null,
    replacedById: null,
    impliedRate: null,
    budgetSwitch: null,
    tagIds: body.tagIds ?? [],
  };
  if (body.kind === 'transfer') {
    const received = body.received ?? body.sent;
    const cross = received.currency !== body.sent.currency;
    return {
      ...base,
      kind: 'transfer',
      categoryId: body.categoryId ?? null,
      postings: [
        own(body.fromAccountId, neg(body.sent)),
        ...(cross
          ? [
              system('conversion', body.sent),
              system('conversion', neg(received)),
            ]
          : []),
        own(body.toAccountId, received),
      ],
    } as TransactionView;
  }
  const other = body.foreignAmount ?? body.amount;
  const conversion =
    body.foreignAmount === undefined
      ? []
      : body.kind === 'expense'
        ? [system('conversion', body.amount), system('conversion', neg(other))]
        : [system('conversion', other), system('conversion', neg(body.amount))];
  const lines = body.lines ?? [
    { categoryId: body.categoryId ?? '', amount: other },
  ];
  const postings =
    body.kind === 'expense'
      ? [
          own(body.accountId, neg(body.amount)),
          ...conversion,
          ...lines.map((l) =>
            system(
              'expenses',
              l.amount,
              l.categoryId,
              body.spread ?? undefined,
            ),
          ),
        ]
      : [
          ...lines.map((l) => system('income', neg(l.amount), l.categoryId)),
          ...conversion,
          own(body.accountId, body.amount),
        ];
  return {
    ...base,
    kind: body.kind,
    categoryId: body.categoryId ?? null,
    postings,
  } as TransactionView;
}

const amount = (currency: string) =>
  fc
    .integer({ min: 1, max: 99_999_999 })
    .map((minor) => money(minor, currency));
const currency = fc.constantFrom(...currencies);
const entryFields = fc.record(
  {
    occurredOn: fc.constantFrom<LocalDate[]>(
      '2026-01-31' as LocalDate,
      '2026-03-14' as LocalDate,
    ),
    note: fc.constantFrom('Market', 'Lunch with Alex'),
    tagIds: fc.constantFrom<string[][]>(['trip'], ['trip', 'work']),
  },
  { requiredKeys: ['occurredOn'] },
);

const spend = fc
  .tuple(
    fc.constantFrom('expense' as const, 'income' as const),
    currency,
    fc.option(currency, { nil: undefined }),
    fc.integer({ min: 1, max: 3 }),
    fc.option(fc.boolean(), { nil: undefined }),
    entryFields,
  )
  .chain(([kind, own, foreign, parts, spread, fields]) =>
    fc
      .record({
        amount: amount(own),
        foreignAmount:
          foreign === undefined || foreign === own
            ? fc.constant(undefined)
            : amount(foreign),
      })
      .map(({ amount: value, foreignAmount }): CreateTransactionBody => {
        const total = foreignAmount ?? value;
        const common = {
          accountId: own.toLowerCase(),
          amount: value,
          ...(parts > 1 && total.amountMinor >= parts
            ? { lines: splitEvenly(total, parts) }
            : { categoryId: 'food' }),
          ...(foreignAmount === undefined ? {} : { foreignAmount }),
          ...fields,
        };
        return kind === 'expense'
          ? {
              kind: 'expense',
              ...common,
              // A split's lines keep what they had without being sent.
              ...('lines' in common || spread === undefined ? {} : { spread }),
            }
          : { kind: 'income', ...common };
      }),
  );

// `total` in `parts` lines, the remainder on the last.
function splitEvenly(total: Money, parts: number) {
  const share = Math.floor(total.amountMinor / parts);
  return ['food', 'fun', 'rent'].slice(0, parts).map((categoryId, i) => ({
    categoryId,
    amount: money(
      i === parts - 1 ? total.amountMinor - share * (parts - 1) : share,
      total.currency,
    ),
  }));
}

const accountArb = fc.constantFrom(...accounts);
const transferBody = fc
  .tuple(accountArb, accountArb, fc.boolean(), entryFields)
  .filter(([from, to]) => from.id !== to.id)
  .chain(([from, to, withCategory, fields]) =>
    fc
      .record({ sent: amount(from.currency), received: amount(to.currency) })
      .map(({ sent, received }): CreateTransactionBody => ({
        kind: 'transfer',
        fromAccountId: from.id,
        toAccountId: to.id,
        sent,
        ...(sent.currency === received.currency ? {} : { received }),
        ...(withCategory ? { categoryId: 'moves' } : {}),
        ...fields,
      })),
  );

describe('draftFromEntry', () => {
  it('rebuilds the request the entry came from, in any locale', async () => {
    await fc.assert(
      fc.property(
        fc.oneof(spend, transferBody),
        fc.constantFrom('en-US', 'de-DE', 'fr-FR', 'ar-EG'),
        (body, locale) => {
          const entry = entryFor(body);
          if (!isEditable(entry)) throw new Error('not editable');
          const result = toBody(draftFromEntry(entry, locale), {
            accounts,
            locale,
          });
          expect(result).toEqual({ ok: true, body });
        },
      ),
    );
  });

  it('keeps a foreign price as its own field', () => {
    const entry = entryFor({
      kind: 'expense',
      accountId: 'usd',
      amount: money(1_350, 'USD'),
      foreignAmount: money(1_240, 'EUR'),
      categoryId: 'food',
    });
    if (!isEditable(entry)) throw new Error('not editable');
    expect(draftFromEntry(entry, 'en-US')).toMatchObject({
      amount: '13.50',
      foreign: '12.40',
      foreignCurrency: 'EUR',
    });
  });

  it('turns a split into lines', () => {
    const entry = entryFor({
      kind: 'expense',
      accountId: 'usd',
      amount: money(8_000, 'USD'),
      lines: [
        { categoryId: 'food', amount: money(6_000, 'USD') },
        { categoryId: 'fun', amount: money(2_000, 'USD') },
      ],
    });
    if (!isEditable(entry)) throw new Error('not editable');
    expect(draftFromEntry(entry, 'en-US')).toMatchObject({
      categoryId: '',
      lines: [
        { categoryId: 'food', amount: '60.00' },
        { categoryId: 'fun', amount: '20.00' },
      ],
    });
  });

  it('only offers the kinds the form can express', () => {
    const entry = entryFor({
      kind: 'expense',
      accountId: 'usd',
      amount: money(100, 'USD'),
      categoryId: 'food',
    });
    expect(isEditable(entry)).toBe(true);
    for (const kind of ['opening', 'write_off', 'reversal', 'budget_switch'])
      expect(isEditable({ ...entry, kind } as TransactionView)).toBe(false);
  });
});
