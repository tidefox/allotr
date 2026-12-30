import { maxBundleBytes } from '@allotr/shared';
import { describe, expect, it } from 'vitest';
import { importedCounts, kilobytes, parseImportFile } from './import-model.ts';

describe('importedCounts', () => {
  it('keeps non-zero counts in display order', () => {
    const rows = importedCounts({
      accounts: 2,
      categoriesCreated: 0,
      categoriesMatched: 1,
      rates: 0,
      tags: 0,
      transactions: 40,
      bills: 0,
      billPayments: 0,
      reconciliations: 0,
      ious: 0,
      pools: 0,
      budgets: 0,
      coverOverrides: 0,
      withdrawalLinks: 0,
      goals: 0,
      recurring: 0,
    });
    expect(rows).toEqual([
      { key: 'accounts', count: 2 },
      { key: 'categoriesMatched', count: 1 },
      { key: 'transactions', count: 40 },
    ]);
  });
});

describe('parseImportFile', () => {
  it('parses JSON', () => {
    expect(parseImportFile('{"a":1}', 7)).toEqual({
      ok: true,
      value: { a: 1 },
    });
  });
  it('refuses text that is not JSON', () => {
    expect(parseImportFile('nope', 4)).toEqual({
      ok: false,
      reason: 'notJson',
    });
  });
  it('refuses a file over the limit before parsing', () => {
    expect(parseImportFile('{}', maxBundleBytes + 1)).toEqual({
      ok: false,
      reason: 'tooLarge',
    });
  });
});

describe('kilobytes', () => {
  it('rounds and never shows zero', () => {
    expect(kilobytes(10)).toBe(1);
    expect(kilobytes(2048)).toBe(2);
    expect(kilobytes(1536)).toBe(2);
  });
});
