import { money, type ParsedLineView } from '@allotr/shared';
import { describe, expect, it } from 'vitest';
import { bodyFromLine, inputFromLine, needsOnlyCategory } from './from-line.ts';

const main = { id: 'main', name: 'Main', currency: 'USD', match: 'default' };
const food = { id: 'food', name: 'Food', match: 'prefix' };

function line(more: Record<string, unknown> = {}): ParsedLineView {
  return {
    status: 'ready',
    form: 'entry',
    kind: 'expense',
    amount: money(840, 'USD'),
    foreignAmount: null,
    received: null,
    account: main,
    toAccount: null,
    category: food,
    lines: [],
    people: [],
    ownShare: null,
    note: null,
    date: '2026-03-10',
    time: null,
    tags: [],
    funding: null,
    spread: null,
    pieces: [],
    unknown: [],
    missing: [],
    problems: [],
    notices: [],
    lastUsed: null,
    ...more,
  } as unknown as ParsedLineView;
}

describe('bodyFromLine', () => {
  it('sends the entry as read, and the day only when it was typed', () => {
    expect(bodyFromLine(line())).toEqual({
      type: 'entry',
      body: {
        kind: 'expense',
        accountId: 'main',
        amount: money(840, 'USD'),
        categoryId: 'food',
      },
    });
    expect(
      bodyFromLine(line({ pieces: [{ field: 'date', start: 0, end: 1 }] })),
    ).toMatchObject({ body: { occurredOn: '2026-03-10' } });
  });

  it('sends a bill shared with people as one', () => {
    expect(
      bodyFromLine(
        line({
          people: [{ name: 'Sam', known: true, amount: money(400, 'USD') }],
          ownShare: money(440, 'USD'),
        }),
      ),
    ).toMatchObject({
      type: 'iou',
      body: {
        people: [{ person: 'Sam', amount: money(400, 'USD') }],
        ownShare: { categoryId: 'food', amount: money(440, 'USD') },
      },
    });
  });

  it('sends how it counts only when it was typed', () => {
    expect(bodyFromLine(line())?.body).not.toHaveProperty('spread');
    for (const spread of [true, false])
      expect(bodyFromLine(line({ spread }))).toMatchObject({
        body: { spread },
      });
    expect(
      bodyFromLine(
        line({
          spread: true,
          people: [{ name: 'Sam', known: true, amount: money(400, 'USD') }],
          ownShare: money(440, 'USD'),
        }),
      ),
    ).toMatchObject({ body: { ownShare: { spread: true } } });
    expect(inputFromLine(line({ spread: false }), 'en').spread).toBe(false);
    expect(inputFromLine(line(), 'en').spread).toBeNull();
  });

  it('never sends a line that is not ready', () => {
    for (const status of ['incomplete', 'invalid', 'unsupported', 'empty'])
      expect(bodyFromLine(line({ status }))).toBeNull();
    expect(bodyFromLine(line({ category: null }))).toBeNull();
  });
});

describe('inputFromLine', () => {
  it('takes a default account as a suggestion, a typed one as a choice', () => {
    expect(inputFromLine(line(), 'en').accountId).toBeNull();
    expect(
      inputFromLine(line({ account: { ...main, match: 'name' } }), 'en')
        .accountId,
    ).toBe('main');
  });

  it('uses unknown words as the payee, spelled as it was before', () => {
    const unknown = [
      { text: 'green', start: 0, end: 1 },
      { text: 'market', start: 2, end: 3 },
    ];
    expect(inputFromLine(line({ unknown }), 'en').note).toBe('green market');
    const lastUsed = { note: 'Green Market', match: 'exact' };
    expect(inputFromLine(line({ unknown, lastUsed }), 'en').note).toBe(
      'Green Market',
    );
    expect(
      inputFromLine(
        line({ unknown, lastUsed: { note: 'Green Markets', match: 'prefix' } }),
        'en',
      ).note,
    ).toBe('green market');
  });
});

describe('needsOnlyCategory', () => {
  const open = { status: 'invalid', category: null };
  it('is true for an unknown category and nothing else', () => {
    const problem = { code: 'unknown-category', text: 'x' };
    expect(needsOnlyCategory(line({ ...open, problems: [problem] }))).toBe(
      true,
    );
    expect(
      needsOnlyCategory(
        line({ ...open, problems: [problem, { code: 'unknown-tag' }] }),
      ),
    ).toBe(false);
    expect(needsOnlyCategory(line({ ...open, amount: null }))).toBe(false);
    expect(needsOnlyCategory(line({ ...open, kind: 'transfer' }))).toBe(false);
  });
});
