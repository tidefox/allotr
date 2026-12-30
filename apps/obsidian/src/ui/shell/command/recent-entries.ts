import { queryOptions } from '@tanstack/react-query';
import type { EntryKind } from '@/features/quick-entry/draft';
import { call } from '@/lib/api';
import { endpoints } from '@/lib/endpoints';

/**
 * The latest entries of a kind, newest first, or those whose note contains
 * `words`: where the log panel's recent notes come from. Under `transactions`, so a
 * new entry refreshes it.
 */
export function recentEntriesQuery(kind: EntryKind, words = '') {
  return queryOptions({
    queryKey: ['transactions', 'notes', kind, words],
    queryFn: () =>
      call(endpoints.transactions, {
        query: {
          type: kind,
          undone: 'hide',
          limit: words === '' ? 100 : 20,
          q: words === '' ? undefined : words.slice(0, 100),
        },
      }),
    staleTime: 60_000,
  });
}
