import { money, type LineProblem, type ParsedLineView } from '@allotr/shared';
import { describe, expect, it } from 'vitest';
import {
  applyFix,
  enterDoes,
  fixesFor,
  hasGuess,
  missingText,
  problemText,
} from './line-text.ts';

const line = (more: Record<string, unknown>) =>
  ({
    status: 'ready',
    kind: 'expense',
    amount: money(100, 'USD'),
    foreignAmount: null,
    account: null,
    toAccount: null,
    category: null,
    lines: [],
    tags: [],
    unknown: [],
    missing: [],
    problems: [],
    lastUsed: null,
    ...more,
  }) as unknown as ParsedLineView;

const unknown = { code: 'unknown-category', text: 'x' };

describe('enterDoes', () => {
  it.each([
    ['nothing', { status: 'empty' }],
    ['nothing', { status: 'incomplete', amount: null, missing: ['amount'] }],
    ['go', { status: 'unsupported' }],
    ['log', {}],
    ['pick', { status: 'invalid', problems: [unknown] }],
    [
      'check',
      {
        status: 'invalid',
        problems: [unknown],
        lastUsed: { match: 'exact', category: { id: 'c' } },
      },
    ],
    [
      'pick',
      {
        status: 'invalid',
        problems: [unknown],
        lastUsed: { match: 'prefix', category: { id: 'c' } },
      },
    ],
    ['open', { status: 'incomplete', missing: ['to-account'] }],
    ['fix', { status: 'invalid', problems: [{ code: 'missing-sign' }] }],
  ])('%s for %j', (does, more) => {
    expect(enterDoes(line(more))).toBe(does);
  });
});

it('sees a shortened name anywhere in the line', () => {
  const short = { match: 'prefix' };
  expect(hasGuess(line({ category: { match: 'name' } }))).toBe(false);
  expect(hasGuess(line({ category: short }))).toBe(true);
  expect(hasGuess(line({ toAccount: short }))).toBe(true);
  expect(hasGuess(line({ lines: [{ category: short }] }))).toBe(true);
  expect(hasGuess(line({ tags: [{ match: 'last-word' }] }))).toBe(true);
});

describe('fixes', () => {
  const problem: LineProblem = {
    code: 'missing-sign',
    start: 0,
    end: 4,
    text: '8.40',
    suggestion: '-8.40',
    candidates: [],
  };

  it('puts the fix where the problem was', () => {
    expect(applyFix('8.40 lunch', problem, '-8.40')).toBe('-8.40 lunch');
    expect(applyFix('-8 a b c', { start: 5, end: 6 }, '')).toBe('-8 a c');
  });

  it('offers every reading of what can be read in two ways', () => {
    expect(fixesFor(problem)).toEqual(['-8.40']);
    expect(
      fixesFor({
        ...problem,
        candidates: [
          { text: '-8.40', id: null },
          { text: '+8.40', id: null },
        ],
      }),
    ).toEqual(['-8.40', '+8.40']);
    expect(fixesFor({ ...problem, suggestion: null })).toEqual([]);
  });

  it('names the text and what is missing', () => {
    expect(problemText(problem)).toContain('8.40');
    expect(missingText(line({ missing: ['amount', 'category'] }))).toBe(
      'still needs an amount and a category',
    );
    expect(missingText(line({}))).toBeNull();
  });
});
