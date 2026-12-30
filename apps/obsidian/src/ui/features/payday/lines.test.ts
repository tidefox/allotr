import { money, type PaydayPlanView } from '@allotr/shared';
import { describe, expect, it } from 'vitest';
import { initialTexts, lineKey, overPlanned, toConfirmBody } from './lines.ts';

const usd = (n: number) => money(n, 'USD');
type Line = PaydayPlanView['lines'][number];
const line = (extra: Partial<Line>): Line => ({
  budgetId: null,
  categoryId: null,
  tagId: null,
  current: usd(0),
  suggested: usd(0),
  prefill: usd(0),
  ...extra,
});

const lines = [
  line({ budgetId: 'b1', prefill: usd(90_000) }),
  line({ categoryId: 'c1', suggested: usd(20_000), prefill: usd(20_000) }),
  line({ categoryId: 'c2' }),
];

describe('planning more than there is', () => {
  const plan = {
    lines: [
      line({ budgetId: 'b1', current: usd(90_000) }),
      line({ categoryId: 'c1' }),
    ],
    toPlan: usd(100_000),
    missingRates: [],
  };
  const over = (texts: Record<string, string>, more = {}) =>
    overPlanned({ ...plan, ...more }, texts, 'en-US');

  it('says by how much, and nothing up to the whole paycheck', () => {
    expect(over({ b1: '900', c1: '100' })).toBeNull();
    expect(over({ b1: '900', c1: '100.01' })).toEqual(usd(1));
  });

  it('adds what bills already take past the paycheck', () => {
    const short = { toPlan: usd(-20_000) };
    expect(over({ b1: '900', c1: '' }, short)).toEqual(usd(110_000));
    expect(over({}, { ...short, lines: [] })).toEqual(usd(20_000));
  });

  it('counts what an empty budget keeps', () => {
    expect(over({ b1: '', c1: '150' })).toEqual(usd(5_000));
  });

  it('waits for amounts it can read and rates it knows', () => {
    expect(over({ b1: '5000', c1: 'lots' })).toBeNull();
    expect(over({ b1: '5000', c1: '' }, { missingRates: ['EUR'] })).toBeNull();
  });
});

describe('payday sheet lines', () => {
  it('starts each field from the prefill, empty for none', () => {
    const texts = initialTexts(lines, 'en-US');
    expect(texts.b1).toBe('900.00');
    expect(texts.c1).toBe('200.00');
    expect(texts.c2).toBe('');
    expect(lineKey(lines[2] as Line)).toBe('c2');
  });

  it('plans new categories only when they have an amount', () => {
    const result = toConfirmBody(
      lines,
      { b1: '850', c1: '200', c2: '' },
      'USD',
      'en-US',
      undefined,
    );
    expect(result).toEqual({
      ok: true,
      body: {
        budgets: [
          { budgetId: 'b1', amount: usd(85_000) },
          { categoryId: 'c1', amount: usd(20_000) },
        ],
      },
    });
  });

  it('leaves a budget with an empty field as it is', () => {
    expect(
      toConfirmBody(
        lines,
        { b1: ' ', c1: '200', c2: '' },
        'USD',
        'en-US',
        undefined,
      ),
    ).toEqual({
      ok: true,
      body: { budgets: [{ categoryId: 'c1', amount: usd(20_000) }] },
    });
  });

  it('reports bad text and zero, which no budget can have', () => {
    expect(
      toConfirmBody(
        lines,
        { b1: 'lots', c1: '0', c2: '-5' },
        'USD',
        'en-US',
        undefined,
      ),
    ).toEqual({ ok: false, invalid: ['b1', 'c1', 'c2'] });
  });

  it('passes the savings transfer through', () => {
    const savings = { fromAccountId: 'a', toAccountId: 'b' };
    const result = toConfirmBody([], {}, 'USD', 'en-US', savings);
    expect(result).toEqual({ ok: true, body: { budgets: [], savings } });
  });
});
