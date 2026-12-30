import { money, type CurrencyCode, type StatementRow } from '@allotr/shared';
import { moneyToDecimal } from '@allotr/shared';

// What the tests write statement files with. Not part of the package's API.

export type WrittenRow = Readonly<{
  date: string;
  amountMinor: number;
  description: string;
  bankId?: string;
}>;

export type Encoding =
  'utf-8' | 'utf-8-bom' | 'utf-16le' | 'utf-16be' | 'windows-1252';

// The characters Windows-1252 keeps between 0x80 and 0x9F that tests use.
const cp1252: Readonly<Record<string, number>> = {
  '€': 0x80,
  '–': 0x96,
  '“': 0x93,
  '”': 0x94,
};

export function encode(text: string, encoding: Encoding = 'utf-8'): Uint8Array {
  if (encoding === 'windows-1252') {
    return Uint8Array.from(
      Array.from(text),
      (c) => cp1252[c] ?? c.charCodeAt(0),
    );
  }
  if (encoding === 'utf-16le' || encoding === 'utf-16be') {
    const big = encoding === 'utf-16be';
    const bytes = big ? [0xfe, 0xff] : [0xff, 0xfe];
    for (let i = 0; i < text.length; i += 1) {
      const unit = text.charCodeAt(i);
      const pair = [unit >> 8, unit & 0xff];
      bytes.push(...(big ? pair : pair.reverse()));
    }
    return Uint8Array.from(bytes);
  }
  const bytes: number[] = encoding === 'utf-8-bom' ? [0xef, 0xbb, 0xbf] : [];
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (code < 0x80) bytes.push(code);
    else if (code < 0x800) bytes.push(0xc0 | (code >> 6), 0x80 | (code & 63));
    else if (code < 0x10000) {
      bytes.push(
        0xe0 | (code >> 12),
        0x80 | ((code >> 6) & 63),
        0x80 | (code & 63),
      );
    } else {
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 63),
        0x80 | ((code >> 6) & 63),
        0x80 | (code & 63),
      );
    }
  }
  return Uint8Array.from(bytes);
}

const decimal = (amountMinor: number, currency: CurrencyCode) =>
  moneyToDecimal(money(amountMinor, currency));

const quote = (text: string) => `"${text.replaceAll('"', '""')}"`;

export function writeCsv(
  rows: readonly WrittenRow[],
  currency: CurrencyCode,
  style: Readonly<{ delimiter: ',' | ';' | '\t'; mark: '.' | ',' }>,
): string {
  const { delimiter, mark } = style;
  const lines = rows.map((r) =>
    [
      r.date,
      quote(r.description),
      quote(decimal(r.amountMinor, currency).replace('.', mark)),
    ].join(delimiter),
  );
  return [['Date', 'Description', 'Amount'].join(delimiter), ...lines, ''].join(
    '\r\n',
  );
}

const escape = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

export function writeOfx(
  rows: readonly WrittenRow[],
  currency: CurrencyCode,
  version: 1 | 2,
  closing?: Readonly<{ amountMinor: number; on: string }>,
): string {
  const leaf = (tag: string, value: string) =>
    version === 1 ? `<${tag}>${value}` : `<${tag}>${value}</${tag}>`;
  const body = rows.map((r) =>
    [
      '<STMTTRN>',
      leaf('TRNTYPE', r.amountMinor < 0 ? 'DEBIT' : 'CREDIT'),
      leaf('DTPOSTED', r.date.replaceAll('-', '')),
      leaf('TRNAMT', decimal(r.amountMinor, currency)),
      ...(r.bankId === undefined ? [] : [leaf('FITID', r.bankId)]),
      leaf('NAME', escape(r.description)),
      '</STMTTRN>',
    ].join('\n'),
  );
  const header =
    version === 1
      ? 'OFXHEADER:100\nDATA:OFXSGML\nVERSION:102\n'
      : '<?xml version="1.0"?>\n<?OFX OFXHEADER="200" VERSION="211"?>';
  return [
    header,
    '<OFX>',
    '<STMTRS>',
    leaf('CURDEF', currency),
    '<BANKTRANLIST>',
    ...body,
    '</BANKTRANLIST>',
    ...(closing === undefined
      ? []
      : [
          '<LEDGERBAL>',
          leaf('BALAMT', decimal(closing.amountMinor, currency)),
          leaf('DTASOF', closing.on.replaceAll('-', '')),
          '</LEDGERBAL>',
        ]),
    '</STMTRS>',
    '</OFX>',
    '',
  ].join('\n');
}

export function writeQif(
  rows: readonly WrittenRow[],
  currency: CurrencyCode,
): string {
  const records = rows.map((r) =>
    [
      `D${r.date}`,
      `T${decimal(r.amountMinor, currency)}`,
      ...(r.description === '' ? [] : [`P${r.description}`]),
      '^',
    ].join('\n'),
  );
  return ['!Type:Bank', ...records, ''].join('\n');
}

export const written = (rows: readonly StatementRow[]): WrittenRow[] =>
  rows.map((r) => ({
    date: r.date,
    amountMinor: r.amount.amountMinor,
    description: r.description,
    ...(r.bankId === undefined ? {} : { bankId: r.bankId }),
  }));
