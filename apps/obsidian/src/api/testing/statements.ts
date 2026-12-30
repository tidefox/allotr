import { moneyToDecimal, money } from '@allotr/shared';

// Made-up statement files for the tests of the statement import.

/** [date, amount in cents, description, bank id] */
export type Line = readonly [string, number, string, string?];

const amount = (minor: number) => moneyToDecimal(money(minor, 'EUR'));

export const csvFile = (lines: readonly Line[]): string =>
  [
    'Date,Description,Amount',
    ...lines.map(([date, minor, text]) => `${date},"${text}",${amount(minor)}`),
    '',
  ].join('\n');

export const ofxFile = (
  lines: readonly Line[],
  closing?: readonly [string, number],
  currency = 'EUR',
): string =>
  [
    `<OFX><STMTRS><CURDEF>${currency}<BANKTRANLIST>`,
    ...lines.map(
      ([date, minor, text, id]) =>
        `<STMTTRN><DTPOSTED>${date.replaceAll('-', '')}<TRNAMT>${amount(minor)}${id === undefined ? '' : `<FITID>${id}`}<NAME>${text}</STMTTRN>`,
    ),
    '</BANKTRANLIST>',
    ...(closing === undefined
      ? []
      : [
          `<LEDGERBAL><BALAMT>${amount(closing[1])}<DTASOF>${closing[0].replaceAll('-', '')}</LEDGERBAL>`,
        ]),
    '</STMTRS></OFX>',
  ].join('\n');

export const base64 = (text: string): string =>
  Buffer.from(text, 'utf8').toString('base64');

/** The columns of `csvFile`, as confirmed by the user. */
export const csvColumns = {
  hasHeader: true,
  date: 0,
  description: 1,
  amount: { kind: 'signed', column: 2 },
  currency: null,
  flip: false,
} as const;
