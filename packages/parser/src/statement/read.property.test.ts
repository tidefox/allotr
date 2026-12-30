import { currencyCode } from '@allotr/shared';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { readStatement } from './read.ts';
import {
  encode,
  writeCsv,
  writeOfx,
  writeQif,
  written,
  type WrittenRow,
} from './testing.ts';
import { StatementError } from './types.ts';

const usd = currencyCode('USD');

// One line of printable text as a parser gives it back: trimmed, with single
// spaces.
const description = fc
  .array(
    fc.constantFrom(
      ...'abcXYZ019 ,;"\'&<>éü€$^!()-.\t'.split(''),
      '日',
      '🙂',
      '&amp;',
      ']]>',
    ),
    { maxLength: 30 },
  )
  .map((c) => c.join('').replace(/\s+/g, ' ').trim());

const row = fc.record({
  date: fc
    .date({
      min: new Date('2000-01-01'),
      max: new Date('2060-12-31'),
      noInvalidDate: true,
    })
    .map((d) => d.toISOString().slice(0, 10)),
  amountMinor: fc.integer({ min: -1_000_000_000, max: 1_000_000_000 }),
  description,
});
const rows = fc.array(row, { minLength: 1, maxLength: 20 });

const back = (text: string) =>
  written(
    readStatement(encode(text), { currency: usd, dateOrder: 'ymd' }).rows,
  );

describe('writing rows and reading them back', () => {
  it('CSV, with every delimiter and either mark', async () => {
    await fc.assert(
      fc.property(
        rows,
        fc.constantFrom(',', ';', '\t'),
        fc.constantFrom('.', ','),
        (items, delimiter, mark) => {
          const text = writeCsv(items, usd, {
            delimiter: delimiter,
            mark: mark,
          });
          expect(back(text)).toEqual(items);
        },
      ),
    );
  });

  it('OFX 1.x and 2.x, with bank ids', async () => {
    await fc.assert(
      fc.property(rows, fc.constantFrom(1, 2), (items, version) => {
        const withIds: WrittenRow[] = items.map((r, i) => ({
          ...r,
          bankId: `ID${String(i)}`,
        }));
        expect(back(writeOfx(withIds, usd, version))).toEqual(withIds);
      }),
    );
  });

  it('QIF', async () => {
    await fc.assert(
      fc.property(rows, (items) => {
        // A payee of this name is the opening balance line, not a row.
        fc.pre(
          items.every((r) => r.description.toLowerCase() !== 'opening balance'),
        );
        expect(back(writeQif(items, usd))).toEqual(items);
      }),
    );
  });
});

// Text made of the pieces the parsers look for, and any text.
const soup = fc
  .array(
    fc.oneof(
      fc.constantFrom(
        '<',
        '>',
        '/',
        '"',
        ',',
        ';',
        '\n',
        '\r',
        '^',
        '!Type:Bank\n',
        '<OFX>',
        '<STMTTRN>',
        '</STMTTRN>',
        '<!--',
        '<![CDATA[',
        ']]>',
        '&#99999999;',
        '&#x110000;',
        'OFXHEADER',
        'D',
        'T',
        '2026-01-01',
        '1.000,00',
        '01/02/03',
        '-',
        '(',
        ' ',
        '\0',
      ),
      fc.string({ unit: 'binary', maxLength: 8 }),
    ),
    { maxLength: 80 },
  )
  .map((parts) => parts.join(''));

function reads(bytes: Uint8Array): void {
  try {
    readStatement(bytes, { currency: usd });
  } catch (error) {
    if (!(error instanceof StatementError)) throw error;
  }
}

describe('any input', () => {
  it('is read or refused, never something else', async () => {
    await fc.assert(
      fc.property(soup, (text) => {
        reads(encode(text));
        reads(encode(`OFXHEADER:100\n${text}`));
        reads(encode(`!Type:Bank\n${text}`));
        reads(encode(`Date,Description,Amount\n${text}`));
      }),
      { numRuns: 500 },
    );
    await fc.assert(
      fc.property(fc.uint8Array({ maxLength: 300 }), (bytes) => {
        reads(bytes);
      }),
    );
  });

  it('crafted input of the full size is done with quickly', () => {
    const size = 1_900_000;
    const big = (unit: string) => unit.repeat(Math.ceil(size / unit.length));
    const inputs = [
      big('"'),
      `a,b\n${big('"a,')}`,
      `a,b\n${big('\n"')}`,
      big(','),
      big('<'),
      `<OFX>${big('<A>')}`,
      `<OFX>${big('<!--')}`,
      `<OFX>${big('<![CDATA[')}`,
      `<OFX><NAME>${big('&#')}`,
      `!Type:Bank\nD${big('1 ')}\nT${big('(')}\n^\n`,
      `Date,Description,Amount\n2026-01-01,${big(' ')},${big('1,')}`,
    ];
    const started = Date.now();
    for (const input of inputs) reads(encode(input));
    expect(Date.now() - started).toBeLessThan(20_000);
  }, 60_000);
});
