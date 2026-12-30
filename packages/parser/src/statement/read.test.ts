import { currencyCode, statementLimits } from '@allotr/shared';
import { describe, expect, it } from 'vitest';
import { readStatement } from './read.ts';
import { encode } from './testing.ts';
import { StatementError } from './types.ts';

const usd = currencyCode('USD');
const read = (text: string, options = {}) =>
  readStatement(encode(text), { currency: usd, ...options });

function refusal(text: string, options = {}): string {
  try {
    read(text, options);
  } catch (error) {
    if (error instanceof StatementError) return error.code;
    throw error;
  }
  throw new Error('not refused');
}

describe('what is asked', () => {
  const ambiguous = 'Date,Description,Amount\n03/04/2026,Tea,-2.00\n';

  it('asks the date order when no date says it, and reads no rows', () => {
    const asked = read(ambiguous);
    expect(asked.questions).toEqual(['dateOrder']);
    expect(asked.rows).toEqual([]);
    expect(read(ambiguous, { dateOrder: 'dmy' }).rows[0]?.date).toBe(
      '2026-04-03',
    );
    expect(read(ambiguous, { dateOrder: 'mdy' }).rows[0]?.date).toBe(
      '2026-03-04',
    );
  });

  it('asks when the dates say both orders, and lists what does not fit', () => {
    const both =
      'Date,Description,Amount\n13/04/2026,A,-1.00\n04/13/2026,B,-1.00\n';
    expect(read(both).questions).toEqual(['dateOrder']);
    const answered = read(both, { dateOrder: 'dmy' });
    expect(answered.rows).toHaveLength(1);
    expect(answered.errors).toEqual([
      { line: 3, reason: 'The date cannot be read.' },
    ]);
  });

  it('asks the decimal mark when a lone mark could group thousands', () => {
    const text = 'Date;Description;Amount\n2026-01-02;Van;-1,500\n';
    expect(read(text).questions).toEqual(['decimalMark']);
    expect(read(text, { decimalMark: ',' }).rows[0]?.amount.amountMinor).toBe(
      -150,
    );
    expect(read(text, { decimalMark: '.' }).rows[0]?.amount.amountMinor).toBe(
      -150000,
    );
  });

  it('lets the file overrule a remembered date order', () => {
    const rows = read('Date,Description,Amount\n04/13/2026,A,-1.00\n', {
      dateOrder: 'dmy',
    }).rows;
    expect(rows[0]?.date).toBe('2026-04-13');
  });

  it('offers the saved mapping of the same columns', () => {
    const text = 'When,What,Cost\n2026-01-02,Tea,2.00\n';
    const first = read(text).csv;
    if (first === null) throw new Error('not read as CSV');
    const mapping = { ...first.mapping, flip: true };
    const again = read(text, {
      saved: (key: string) =>
        key === first.columnsKey ? { mapping } : undefined,
    });
    expect(again.rows[0]?.amount.amountMinor).toBe(-200);
  });
});

describe('files that are refused', () => {
  it.each([
    ['', 'statement_empty'],
    ['just a note to myself', 'statement_unknown'],
    ['PK\u0003\u0004\0\0\0', 'statement_not_text'],
    ['!Type:Invst\nD1/2/2026\n^\n', 'statement_unknown'],
    [
      '!Account\nNOne\n^\n!Type:Bank\nD1/20/2026\nT1.00\n^\n!Account\nNTwo\n^\n!Type:Bank\nD1/20/2026\nT1.00\n^\n',
      'statement_several_accounts',
    ],
    [
      '<OFX><STMTRS></STMTRS><STMTRS></STMTRS></OFX>',
      'statement_several_accounts',
    ],
    ['<OFX><INVSTMTRS></INVSTMTRS></OFX>', 'statement_unknown'],
    ['<OFX><STMTRS></STMTRS></OFX>', 'statement_empty'],
    [
      '<OFX><STMTRS><CURDEF>EUR<STMTTRN><DTPOSTED>20260101<TRNAMT>1</STMTTRN></STMTRS></OFX>',
      'statement_currency',
    ],
    [
      'Date,Description,Amount,Currency\n2026-01-01,A,-1.00,GBP\n',
      'statement_currency',
    ],
    [
      '<OFX><STMTRS><CURDEF>USD<STMTTRN><DTPOSTED>20260101<TRNAMT>1<CURRENCY><CURRATE>1.1<CURSYM>EUR</CURRENCY></STMTTRN></STMTRS></OFX>',
      'statement_currency',
    ],
  ])('%j', (text, code) => {
    expect(refusal(text)).toBe(code);
  });

  it('a file over the size limit', () => {
    expect(refusal('x'.repeat(statementLimits.bytes + 1))).toBe(
      'statement_too_large',
    );
  });

  it('a file with too many rows, in each format', () => {
    const n = statementLimits.rows + 1;
    expect(
      refusal(`Date,Description,Amount\n${'2026-01-01,a,-1.00\n'.repeat(n)}`),
    ).toBe('statement_too_many_rows');
    expect(refusal(`!Type:Bank\n${'D2026-01-01\nT-1.00\n^\n'.repeat(n)}`)).toBe(
      'statement_too_many_rows',
    );
    expect(
      refusal(
        `<OFX>${'<STMTTRN><DTPOSTED>20260101<TRNAMT>-1</STMTTRN>'.repeat(n)}</OFX>`,
      ),
    ).toBe('statement_too_many_rows');
  });
});
