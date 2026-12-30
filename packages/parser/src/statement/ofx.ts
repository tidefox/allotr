import { statementLimits } from '@allotr/shared';
import { StatementError, type RawRow } from './types.ts';

// OFX 1.x (SGML, with leaf tags left open) and 2.x (XML), bank and card
// statements. A scan from tag to tag, not an XML parser: there is no tree,
// no nesting to run away, and no document type or entity is ever expanded.

export type OfxRead = Readonly<{
  rows: RawRow[];
  currencies: string[];
  closing: Readonly<{ amount: string; date: string }> | null;
}>;

const named: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

/** The five XML entities and numbered characters; nothing else. */
function unescape(text: string): string {
  return text.replace(
    /&(?:#(\d{1,7})|#x([0-9a-fA-F]{1,6})|([a-z]{2,4}));/g,
    (whole, decimal?: string, hex?: string, name?: string) => {
      if (name !== undefined) return named[name] ?? whole;
      const code =
        decimal === undefined
          ? Number.parseInt(hex ?? '', 16)
          : Number(decimal);
      return code > 0x10ffff ? whole : String.fromCodePoint(code);
    },
  );
}

type Fields = Record<string, string>;

export function readOfx(text: string): OfxRead {
  const rows: RawRow[] = [];
  const currencies = new Set<string>();
  let statements = 0;
  let found = false;
  let line = 1;
  let counted = 0;
  const lineAt = (index: number) => {
    for (; counted < index; counted += 1) {
      if (text.charCodeAt(counted) === 10) line += 1;
    }
    return line;
  };
  let txn: (Fields & { line?: string }) | null = null;
  let txnLine = 1;
  let balance: Fields | null = null;
  let closing: OfxRead['closing'] = null;
  const close = () => {
    if (txn === null) return;
    const name = txn.NAME ?? '';
    const memo = txn.MEMO ?? '';
    const description =
      memo === '' || name.includes(memo)
        ? name
        : name === '' || memo.includes(name)
          ? memo
          : `${name} ${memo}`;
    const id = (txn.FITID ?? '').trim();
    rows.push({
      line: txnLine,
      date: (txn.DTPOSTED ?? '').slice(0, 8),
      amount: { kind: 'signed', text: txn.TRNAMT ?? '' },
      description,
      ...(id === '' || id.length > statementLimits.bankId
        ? {}
        : { bankId: id }),
    });
    if (rows.length > statementLimits.rows) {
      throw new StatementError(
        'statement_too_many_rows',
        `The file has more than ${String(statementLimits.rows)} transactions. Choose a shorter period.`,
      );
    }
    txn = null;
  };

  let at = text.indexOf('<');
  while (at !== -1) {
    if (text.startsWith('<!--', at)) {
      const end = text.indexOf('-->', at + 4);
      at = end === -1 ? -1 : text.indexOf('<', end + 3);
      continue;
    }
    const end = text.indexOf('>', at + 1);
    if (end === -1) break;
    const inside = text.slice(at + 1, Math.min(end, at + 80));
    let next = text.indexOf('<', end + 1);
    let value = text.slice(end + 1, next === -1 ? text.length : next);
    // <![CDATA[ … ]]> is the value, taken as written.
    if (
      value.trim() === '' &&
      next !== -1 &&
      text.startsWith('<![CDATA[', next)
    ) {
      const stop = text.indexOf(']]>', next + 9);
      if (stop !== -1) {
        value = text.slice(next + 9, stop);
        next = text.indexOf('<', stop + 3);
      }
    } else {
      value = unescape(value.slice(0, statementLimits.field));
    }
    value = value.slice(0, statementLimits.field).trim();
    const closes = inside.startsWith('/');
    const tag = (closes ? inside.slice(1) : inside).trim().toUpperCase();

    if (tag === 'OFX') found = true;
    else if (tag === 'STMTTRN') {
      close();
      if (!closes) {
        txn = {};
        txnLine = lineAt(at);
      }
    } else if (tag === 'BANKTRANLIST' && closes) close();
    else if ((tag === 'STMTRS' || tag === 'CCSTMTRS') && !closes) {
      statements += 1;
    } else if (tag === 'INVSTMTRS') {
      throw new StatementError(
        'statement_unknown',
        'This is an investment statement. Only bank and card statements can be imported.',
      );
    } else if (tag === 'LEDGERBAL') {
      if (!closes) balance = {};
      else if (balance !== null) {
        if (balance.BALAMT !== undefined && balance.DTASOF !== undefined) {
          closing = {
            amount: balance.BALAMT,
            date: balance.DTASOF.slice(0, 8),
          };
        }
        balance = null;
      }
    } else if (!closes && value !== '') {
      if (tag === 'CURDEF' || tag === 'CURSYM') {
        // ORIGCURRENCY says what was converted from; its CURSYM is not the
        // currency of the amount.
        if (tag === 'CURDEF' || txn?.CURRENCY === '1') {
          currencies.add(value.toUpperCase());
        }
      } else if (txn !== null) txn[tag] = value;
      else if (balance !== null) balance[tag] = value;
    } else if (!closes && txn !== null && tag === 'CURRENCY') {
      txn.CURRENCY = '1';
    } else if (closes && tag === 'CURRENCY' && txn !== null) {
      delete txn.CURRENCY;
    }
    at = next;
  }
  close();
  if (!found) {
    throw new StatementError(
      'statement_unknown',
      'This is not an OFX statement.',
    );
  }
  if (statements > 1) {
    throw new StatementError(
      'statement_several_accounts',
      'The file holds statements for more than one account. Download one account at a time.',
    );
  }
  return { rows, currencies: [...currencies], closing };
}
