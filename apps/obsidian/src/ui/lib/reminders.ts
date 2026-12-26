import { queryOptions } from '@tanstack/react-query';
import { call } from './api.ts';
import { endpoints } from './endpoints.ts';

// The reminder feed (ADR 0024). The plugin makes it on a timer, so it refreshes now and then rather than with an
// entry.

export const remindersQuery = queryOptions({
  queryKey: ['reminders'],
  queryFn: () => call(endpoints.reminders),
  refetchInterval: 5 * 60 * 1000,
});

export function markRead(ids?: readonly string[]) {
  return call(endpoints.markRemindersRead, {
    body: ids === undefined ? {} : { ids: [...ids] },
  });
}

