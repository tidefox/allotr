import {
  addDays,
  localDate,
  money,
  statementRowSchema,
  type StatementRow,
} from '@allotr/shared';
import { describe, expect, it } from 'vitest';
import {
  matchStatement,
  rowKeys,
  type AccountEntry,
  type KeyKind,
  type MatchContext,
} from './statement-match.ts';

const day = (d: string) => localDate(d);
const row = (
  date: string,
  amountMinor: number,
  description = 'Tea',
  bankId?: string,
): StatementRow =>
  statementRowSchema.parse({
    line: 1,
    date,
    amount: money(amountMinor, 'EUR'),
    description,
    ...(bankId === undefined ? {} : { bankId }),
  });
const entry = (
  id: string,
  date: string,
  amountMinor: number,
  keys: Partial<Record<KeyKind, string>> = {},
): AccountEntry => ({
  id,
  date: day(date),
  amountMinor,
  keys: new Map(
    Object.entries(keys).map(([kind, on]) => [kind as KeyKind, [day(on)]]),
  ),
});
const context = (over: Partial<MatchContext> = {}): MatchContext => ({
  known: [],
  entries: [],
  openedOn: day('2026-01-01'),
  reconciledOn: null,
  today: day('2026-03-31'),
  ...over,
});
const kinds = (rows: StatementRow[], over?: Partial<MatchContext>) =>
  matchStatement(rows, context(over)).map((r) => r.match);

describe('row keys', () => {
  it('counts equal rows of one file apart', () => {
    const keys = rowKeys([
      row('2026-03-01', -200),
      row('2026-03-01', -200),
      row('2026-03-01', -200, 'TEA'),
    ]).map((k) => k.key.key);
    expect(new Set(keys).size).toBe(3);
    expect(keys[0]).toBe(
      rowKeys([row('2026-03-01', -200, ' tea ')])[0]?.key.key,
    );
  });

  it('uses the bank id once per file', () => {
    expect(
      rowKeys([
        row('2026-03-01', -200, 'Tea', 'A'),
        row('2026-03-02', -300, 'Tea', 'A'),
      ]).map((k) => [k.key.kind, k.repeatedId]),
    ).toEqual([
      ['bank', false],
      ['print', true],
    ]);
  });
});

describe('matching', () => {
  it('knows a bank id again whatever else the row says', () => {
    expect(
      kinds([row('2026-03-09', -999, 'Changed', 'A')], {
        known: [{ kind: 'bank', key: 'A', entryId: 'e1' }],
      }),
    ).toEqual([{ kind: 'imported', entryId: 'e1' }]);
  });

  it('leaves out what was imported and then undone', () => {
    expect(
      kinds([row('2026-03-09', -1, 'Tea', 'A')], {
        known: [{ kind: 'bank', key: 'A', entryId: null }],
      }),
    ).toEqual([{ kind: 'left-out', reason: 'undone', includable: true }]);
  });

  it('takes an entry up to four days off as probably the same', () => {
    const rows = [row('2026-03-10', -500)];
    for (const [off, kind] of [
      [-4, 'probable'],
      [4, 'probable'],
      [-5, 'new'],
      [5, 'new'],
    ] as const) {
      const date = addDays(day('2026-03-10'), off);
      expect(kinds(rows, { entries: [entry('e', date, -500)] })[0]?.kind).toBe(
        kind,
      );
    }
  });

  it('pairs one to one, nearest first', () => {
    expect(
      kinds([row('2026-03-10', -500), row('2026-03-12', -500)], {
        entries: [entry('e', '2026-03-12', -500)],
      }),
    ).toEqual([
      { kind: 'new' },
      { kind: 'probable', entryId: 'e', changed: false },
    ]);
  });

  it('takes a keyed entry the file should hold as a changed row', () => {
    const entries = [entry('e', '2026-03-10', -500, { print: '2026-03-10' })];
    expect(kinds([row('2026-03-10', -500, 'Other')], { entries })).toEqual([
      { kind: 'probable', entryId: 'e', changed: true },
    ]);
    expect(kinds([row('2026-03-10', -500, 'Other', 'X')], { entries })).toEqual(
      [{ kind: 'probable', entryId: 'e', changed: false }],
    );
  });

  it('does not offer a keyed entry dated outside the file', () => {
    const entries = [entry('e', '2026-03-05', -500, { print: '2026-03-05' })];
    expect(
      kinds([row('2026-03-07', -1), row('2026-03-08', -500)], { entries }),
    ).toEqual([{ kind: 'new' }, { kind: 'new' }]);
  });

  // A download may stop part way through its first or last day.
  it('takes nothing from another day for a key on the file’s edge', () => {
    const entries = [entry('e', '2026-03-05', -500, { print: '2026-03-05' })];
    for (const other of ['2026-03-02', '2026-03-08']) {
      const rows = [row('2026-03-05', -1), row(other, -500)];
      expect(kinds(rows, { entries })[1]).toEqual({ kind: 'new' });
    }
    const covered = [row('2026-03-02', -500), row('2026-03-06', -1)];
    expect(kinds(covered, { entries })[0]?.kind).toBe('probable');
  });

  it('measures from the row the key came from, not the entry’s day', () => {
    const entries = [entry('e', '2026-03-25', -500, { bank: '2026-03-10' })];
    expect(
      kinds([row('2026-03-10', -500, 'Tea', 'B')], { entries })[0],
    ).toEqual({ kind: 'probable', entryId: 'e', changed: true });
  });

  it('leaves out rows before the opening day, reconciled and future ones', () => {
    expect(
      kinds(
        [
          row('2025-12-31', -1),
          row('2026-01-01', -2),
          row('2026-02-01', -3),
          row('2026-04-01', -4),
          row('2026-03-02', 0),
        ],
        { reconciledOn: day('2026-02-01') },
      ),
    ).toEqual([
      { kind: 'left-out', reason: 'before-opening', includable: true },
      { kind: 'left-out', reason: 'reconciled', includable: true },
      { kind: 'left-out', reason: 'reconciled', includable: true },
      { kind: 'left-out', reason: 'future', includable: false },
      { kind: 'left-out', reason: 'zero', includable: false },
    ]);
  });

  it('keeps a row on the opening day', () => {
    expect(kinds([row('2026-01-01', -2)])).toEqual([{ kind: 'new' }]);
  });
});
