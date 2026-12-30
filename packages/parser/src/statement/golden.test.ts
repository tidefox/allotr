import { currencyCode } from '@allotr/shared';
import { describe, expect, it } from 'vitest';
import csv from '../../../../testdata/golden/statement/csv.json' with { type: 'json' };
import ofx from '../../../../testdata/golden/statement/ofx.json' with { type: 'json' };
import qif from '../../../../testdata/golden/statement/qif.json' with { type: 'json' };
import { readStatement } from './read.ts';
import { encode, type Encoding } from './testing.ts';

// Replays testdata/golden/statement: one file per format, every amount made
// up. A row is [line, date, amount in minor units, description, bank id].

type Case = {
  name: string;
  encoding?: string;
  currency: string;
  text: string;
  rows: (string | number)[][];
  errors?: (string | number)[][];
  closing?: (string | number)[];
};

const files: Readonly<Record<string, readonly Case[]>> = { csv, ofx, qif };

describe.each(Object.entries(files))('golden %s', (format, cases) => {
  it.each(cases.map((c) => [c.name, c] as const))('reads %s', (_name, c) => {
    const read = readStatement(
      encode(c.text, (c.encoding ?? 'utf-8') as Encoding),
      { currency: currencyCode(c.currency) },
    );
    expect(read.format).toBe(format);
    expect(read.questions).toEqual([]);
    expect(
      read.rows.map((r) => [
        r.line,
        r.date,
        r.amount.amountMinor,
        r.description,
        ...(r.bankId === undefined ? [] : [r.bankId]),
      ]),
    ).toEqual(c.rows);
    expect(read.errors.map((e) => [e.line, e.reason])).toEqual(c.errors ?? []);
    expect(
      read.closing === null
        ? undefined
        : [read.closing.on, read.closing.amount.amountMinor],
    ).toEqual(c.closing);
  });
});
