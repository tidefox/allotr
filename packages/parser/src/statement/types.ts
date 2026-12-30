import type {
  CsvMapping,
  DateOrder,
  DecimalMark,
  Money,
  StatementLineError,
  StatementRow,
} from '@allotr/shared';

/** Why a whole file is refused; the message says how to fix it. */
export type StatementErrorCode =
  | 'statement_too_large'
  | 'statement_too_many_rows'
  | 'statement_not_text'
  | 'statement_empty'
  | 'statement_unknown'
  | 'statement_several_accounts'
  | 'statement_currency';

export class StatementError extends Error {
  override readonly name = 'StatementError';
  readonly code: StatementErrorCode;

  constructor(code: StatementErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

/** A transaction as written, before dates and amounts are read. */
export type RawRow = Readonly<{
  line: number;
  date: string;
  /** How the amount is written: one value, in and out, or with a marker. */
  amount: Readonly<
    | { kind: 'signed'; text: string }
    | { kind: 'inOut'; in: string; out: string }
    | { kind: 'marker'; text: string; marker: string }
  >;
  description: string;
  bankId?: string | undefined;
}>;

export type CsvInfo = Readonly<{
  header: string[];
  columns: number;
  samples: string[][];
  mapping: CsvMapping;
  /** Names the columns, so a saved mapping is found again. */
  columnsKey: string;
}>;

export type StatementRead = Readonly<{
  format: 'csv' | 'ofx' | 'qif';
  /** Empty while a date order or a decimal mark has to be asked. */
  rows: StatementRow[];
  errors: StatementLineError[];
  questions: ('columns' | 'dateOrder' | 'decimalMark')[];
  csv: CsvInfo | null;
  /** Null when the file has nothing that depends on it, or it is asked. */
  dateOrder: DateOrder | null;
  decimalMark: DecimalMark | null;
  /** The closing balance the file states. */
  closing: Readonly<{ amount: Money; on: StatementRow['date'] }> | null;
}>;
