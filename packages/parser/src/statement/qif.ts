import { statementLimits } from '@allotr/shared';
import { StatementError, type RawRow } from './types.ts';

// QIF bank, cash and card sections. A split transaction is one row with its
// total; transfer and category fields are not read.

const sections = new Set(['bank', 'cash', 'ccard', 'oth a', 'oth l']);

export function readQif(text: string): RawRow[] {
  const rows: RawRow[] = [];
  const accounts = new Set<string>();
  let reading = false;
  let found = false;
  let inAccount = false;
  let accountName = '';
  let fields: Record<string, string> = {};
  let start = 0;
  const lines = text.split(/\r\n|\r|\n/);
  const finish = () => {
    if (start !== 0 && reading) {
      const payee = fields.P ?? '';
      const memo = fields.M ?? '';
      // The opening balance line some exports begin with is not a
      // transaction.
      if (payee.trim().toLowerCase() !== 'opening balance') {
        if (accountName !== '') accounts.add(accountName);
        rows.push({
          line: start,
          date: (fields.D ?? '').replaceAll(' ', ''),
          amount: { kind: 'signed', text: fields.T ?? fields.U ?? '' },
          description:
            memo === '' || payee === memo
              ? payee
              : payee === ''
                ? memo
                : `${payee} ${memo}`,
        });
        if (rows.length > statementLimits.rows) {
          throw new StatementError(
            'statement_too_many_rows',
            `The file has more than ${String(statementLimits.rows)} transactions. Choose a shorter period.`,
          );
        }
      }
    }
    fields = {};
    start = 0;
  };
  for (const [index, raw] of lines.entries()) {
    const line = raw.slice(0, statementLimits.field).trimEnd();
    if (line === '') continue;
    if (line.startsWith('!')) {
      finish();
      const header = line.slice(1).trim().toLowerCase();
      inAccount = header === 'account';
      reading = header.startsWith('type:') && sections.has(header.slice(5));
      found ||= reading;
      continue;
    }
    if (line === '^') {
      if (!inAccount) finish();
      continue;
    }
    if (inAccount) {
      if (line.startsWith('N')) accountName = line.slice(1).trim();
      continue;
    }
    if (!reading) continue;
    const code = line.charAt(0);
    // Split lines (S, E, $) add up to T, which is what is read.
    if ('DTUPM'.includes(code)) {
      if (start === 0) start = index + 1;
      fields[code] = line.slice(1).trim();
    }
  }
  finish();
  if (!found) {
    throw new StatementError(
      'statement_unknown',
      'The QIF file has no bank, cash or card section.',
    );
  }
  if (accounts.size > 1) {
    throw new StatementError(
      'statement_several_accounts',
      'The file holds more than one account. Export one account at a time.',
    );
  }
  return rows;
}
