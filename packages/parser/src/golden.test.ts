import { describe, expect, it } from 'vitest';
import dates from '../../../testdata/golden/parser/dates.json' with { type: 'json' };
import entries from '../../../testdata/golden/parser/entries.json' with { type: 'json' };
import foreign from '../../../testdata/golden/parser/foreign.json' with { type: 'json' };
import loans from '../../../testdata/golden/parser/loans.json' with { type: 'json' };
import mistakes from '../../../testdata/golden/parser/mistakes.json' with { type: 'json' };
import names from '../../../testdata/golden/parser/names.json' with { type: 'json' };
import numbers from '../../../testdata/golden/parser/numbers.json' with { type: 'json' };
import owe from '../../../testdata/golden/parser/owe.json' with { type: 'json' };
import split from '../../../testdata/golden/parser/split.json' with { type: 'json' };
import transfers from '../../../testdata/golden/parser/transfers.json' with { type: 'json' };
import typing from '../../../testdata/golden/parser/typing.json' with { type: 'json' };
import unsupported from '../../../testdata/golden/parser/unsupported.json' with { type: 'json' };
import { parseLine } from './parse.ts';
import { contextOf, golden, type GoldenCase } from './testing.ts';

// Replays testdata/golden/parser (docs/grammar.md "Tests"). Packages have no
// file access, so every file is imported by name.
const files: Readonly<Record<string, readonly GoldenCase[]>> = {
  dates,
  entries,
  foreign,
  mistakes,
  names,
  numbers,
  owe,
  split,
  transfers,
  typing,
  unsupported,
};

describe.each(Object.entries(files))('golden %s', (_name, cases) => {
  it.each(cases.map((test) => [test.input, test] as const))(
    'reads %j',
    (input, test) => {
      const result = parseLine(input, contextOf(test));
      expect(golden(input, result)).toEqual(test.expect);
    },
  );
});

// These say what lending and borrowing will parse to. Until then each line
// is recognised, right or wrong, and named.
describe('golden loans', () => {
  it.each(loans.map((test) => [test.input, test] as const))(
    'names the form of %j',
    (input, test) => {
      expect(parseLine(input, contextOf(test))).toMatchObject({
        status: 'unsupported',
        form: input.startsWith('lend:') ? 'lend' : 'borrow',
      });
    },
  );
});
