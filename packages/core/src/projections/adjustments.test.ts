import { describe, expect, it } from 'vitest';
import {
  transactionId,
  type TransactionId,
  type TransactionKind,
} from '../ledger/types.ts';
import { adjustmentVersions, type AdjustmentHistory } from './adjustments.ts';

const id = transactionId;

// Versions oldest first, each replacing the one before.
function history(
  versions: readonly [string, string | null, TransactionKind?][],
): AdjustmentHistory {
  const byId = new Map(
    versions.map(([name, category, kind], at) => [
      id(name),
      {
        category,
        kind: kind ?? 'expense',
        previous: at === 0 ? undefined : id(versions[at - 1]?.[0] ?? ''),
      },
    ]),
  );
  return {
    previousOf: (each: TransactionId) => byId.get(each)?.previous,
    categoryOf: (each) => byId.get(each)?.category ?? null,
    kindOf: (each) => byId.get(each)?.kind,
  };
}

const found = (linked: string, of: AdjustmentHistory) =>
  [...adjustmentVersions([id(linked)], of)].sort();

describe('adjustmentVersions', () => {
  it('takes a linked entry whatever its category', () => {
    expect(found('a', history([['a', 'old']]))).toEqual(['a']);
  });

  it('takes earlier versions with the first category or none', () => {
    const of = history([
      ['a', 'old'],
      ['b', null],
      ['c', null],
    ]);
    expect(found('c', of)).toEqual(['a', 'b', 'c']);
  });

  it('leaves out versions that explained or became something else', () => {
    const of = history([
      ['a', null],
      ['b', 'food'],
      ['c', null, 'transfer'],
      ['d', null],
    ]);
    expect(found('d', of)).toEqual(['a', 'd']);
  });
});
