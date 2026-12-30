import {
  statementPreviewRowSchema,
  type StatementPreviewRow,
} from '@allotr/shared';
import { describe, expect, it } from 'vitest';
import {
  choose,
  toBase64,
  uncategorisedGroups,
  withAmountKind,
} from './statement-model.ts';

const row = (
  index: number,
  amountMinor: number,
  description: string,
  over: Partial<StatementPreviewRow> = {},
): StatementPreviewRow =>
  statementPreviewRowSchema.parse({
    row: index,
    line: index + 2,
    date: '2026-03-05',
    amount: { amountMinor, currency: 'EUR' },
    description,
    status: 'new',
    certain: false,
    changed: false,
    reason: null,
    includable: true,
    action: 'add',
    entry: null,
    categoryId: null,
    transferAccountId: null,
    transferEntryId: null,
    transferOffer: null,
    startsCycle: false,
    ...over,
  });

describe('statement model', () => {
  it('encodes a large file', () => {
    const bytes = new Uint8Array(100_000).fill(65);
    expect(atob(toBase64(bytes))).toHaveLength(100_000);
  });

  it('groups what needs a category by description and direction', () => {
    const groups = uncategorisedGroups([
      row(0, -100, 'Kiosk'),
      row(1, -200, 'Cafe'),
      row(2, -300, 'CAFE'),
      row(3, 300, 'Cafe'),
      row(4, -100, 'Cafe', { categoryId: 'c' }),
      row(5, -100, 'Cafe', { action: 'skip' }),
    ]);
    expect(groups.map((g) => [g.kind, g.rows])).toEqual([
      ['expense', [1, 2]],
      ['expense', [0]],
      ['income', [3]],
    ]);
  });

  it('replaces a category with a transfer and keeps it when skipped', () => {
    const filed = choose({}, [1, 2], { kind: 'category', categoryId: 'food' });
    expect(filed[2]).toEqual({ row: 2, action: 'add', categoryId: 'food' });
    expect(choose(filed, [1], { kind: 'action', action: 'skip' })[1]).toEqual({
      row: 1,
      action: 'skip',
      categoryId: 'food',
    });
    expect(choose(filed, [1], { kind: 'transfer', accountId: 'a' })[1]).toEqual(
      { row: 1, action: 'add', transferAccountId: 'a' },
    );
  });

  it('keeps the chosen columns when the amount style changes', () => {
    const mapping = {
      hasHeader: true,
      date: 0,
      description: 1,
      amount: { kind: 'signed', column: 2 },
      currency: null,
      flip: true,
    } as const;
    expect(withAmountKind(mapping, 'inOut', 4).amount).toEqual({
      kind: 'inOut',
      out: 2,
      in: 3,
    });
  });
});
