import {
  readStatement,
  StatementError,
  type StatementRead,
} from '@allotr/parser';
import {
  statementLimits,
  type StatementPreview,
  type StatementRequest,
  type StatementResult,
} from '@allotr/shared';
import {
  commitStatement,
  previewStatement,
  RequestProblem,
  savedStatementMappings,
  statementTarget,
  type DB,
} from '@allotr/store';
import type { Kysely } from 'kysely';

// A statement file read for one account (docs/domain.md "Statement
// import"). The file is parsed here on every request and its rows never
// come from the client. Nothing of it is logged or kept.

function bytesOf(base64: string): Uint8Array {
  return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
}

async function read(
  db: Kysely<DB>,
  userId: string,
  request: StatementRequest,
): Promise<{ file: StatementRead; remembered: boolean }> {
  const { currency } = await statementTarget(db, userId, request.accountId);
  const saved = await savedStatementMappings(db, userId, request.accountId);
  try {
    const file = readStatement(bytesOf(request.file), {
      currency,
      mapping: request.mapping,
      dateOrder: request.dateOrder,
      decimalMark: request.decimalMark,
      saved: (key) => saved.get(key),
    });
    return {
      file,
      remembered:
        request.mapping === undefined &&
        file.csv !== null &&
        saved.has(file.csv.columnsKey),
    };
  } catch (error) {
    if (!(error instanceof StatementError)) throw error;
    throw new RequestProblem(400, error.code, error.message);
  }
}

// Columns nobody has confirmed yet are a proposal.
const unconfirmed = (
  request: StatementRequest,
  file: StatementRead,
  remembered: boolean,
): boolean => file.csv !== null && request.mapping === undefined && !remembered;

export async function previewStatementFile(
  db: Kysely<DB>,
  userId: string,
  request: StatementRequest,
  now: Date,
): Promise<StatementPreview> {
  const { file, remembered } = await read(db, userId, request);
  const { csv } = file;
  const review = await previewStatement(
    db,
    userId,
    {
      accountId: request.accountId,
      rows: file.rows,
      closing: file.closing,
      decisions: request.decisions,
    },
    now,
  );
  return {
    format: file.format,
    questions: [
      ...(unconfirmed(request, file, remembered) ? (['columns'] as const) : []),
      ...file.questions,
    ],
    csv:
      csv === null
        ? null
        : {
            header: csv.header,
            columns: csv.columns,
            samples: csv.samples,
            mapping: csv.mapping,
            remembered,
          },
    dateOrder: file.dateOrder,
    decimalMark: file.decimalMark,
    errors: file.errors.slice(0, statementLimits.errors),
    errorCount: file.errors.length,
    ...review,
  };
}

export async function commitStatementFile(
  db: Kysely<DB>,
  userId: string,
  request: StatementRequest,
  now: Date,
): Promise<StatementResult> {
  const { file, remembered } = await read(db, userId, request);
  if (file.questions.length > 0 || unconfirmed(request, file, remembered)) {
    throw new RequestProblem(
      400,
      'statement_unanswered',
      'Confirm how to read the file before importing it.',
    );
  }
  const { csv } = file;
  return commitStatement(
    db,
    userId,
    {
      accountId: request.accountId,
      rows: file.rows,
      closing: file.closing,
      decisions: request.decisions,
      ...(csv === null
        ? {}
        : {
            remember: {
              columnsKey: csv.columnsKey,
              mapping: csv.mapping,
              dateOrder: file.dateOrder,
              decimalMark: file.decimalMark,
            },
          }),
    },
    now,
  );
}
