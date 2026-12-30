import type { ImportResult } from '@allotr/shared';

export const importCountKeys = [
  'accounts',
  'categoriesCreated',
  'categoriesMatched',
  'rates',
  'tags',
  'transactions',
  'bills',
  'billPayments',
  'reconciliations',
  'ious',
  'pools',
  'budgets',
  'coverOverrides',
  'withdrawalLinks',
  'goals',
  'recurring',
] as const satisfies readonly (keyof ImportResult)[];

/** The counts the server reported that are not zero, in display order. */
export function importedCounts(
  result: ImportResult,
): { key: (typeof importCountKeys)[number]; count: number }[] {
  return importCountKeys
    .map((key) => ({ key, count: result[key] }))
    .filter(({ count }) => count > 0);
}

export const maxImportBytes = 10 * 1024 * 1024;

/** What reading a chosen file gives: parsed JSON, or why it cannot be sent. */
export type ParsedFile =
  { ok: true; value: unknown } | { ok: false; reason: 'tooLarge' | 'notJson' };

export function parseImportFile(text: string, bytes: number): ParsedFile {
  if (bytes > maxImportBytes) return { ok: false, reason: 'tooLarge' };
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, reason: 'notJson' };
  }
}

/** Whole kilobytes, at least one, for the file-size line. */
export function kilobytes(bytes: number): number {
  return Math.max(1, Math.round(bytes / 1024));
}
