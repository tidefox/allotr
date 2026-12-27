import { parseLine } from '@allotr/parser';
import type { ParsedLineView } from '@allotr/shared';
import { lastUsedWith, loadLineBook, type DB } from '@allotr/store';
import type { Kysely } from 'kysely';

/**
 * What a typed line means to this user (docs/grammar.md). It reads the names
 * and settings, never writes, and leaves every decision to the parser; how
 * an unknown payee was filed before is a hint beside the answer.
 */
export function parseUserLine(
  db: Kysely<DB>,
  userId: string,
  query: Readonly<{ line: string; defaultAccountId?: string | undefined }>,
  now: Date,
): Promise<ParsedLineView> {
  return db.transaction().execute(async (trx) => {
    const book = await loadLineBook(
      trx,
      userId,
      query.defaultAccountId ?? null,
      now,
    );
    const parsed = parseLine(query.line, book);
    const [words] = parsed.unknown;
    const lastUsed =
      words === undefined || parsed.kind === 'transfer'
        ? null
        : await lastUsedWith(
            trx,
            userId,
            parsed.kind ?? 'expense',
            words.text,
            book,
          );
    return { ...parsed, lastUsed };
  });
}
