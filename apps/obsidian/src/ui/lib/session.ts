import { queryOptions } from '@tanstack/react-query';
import { call } from './api.ts';
import { endpoints } from './endpoints.ts';

/** The ledger's one local user. */
export const sessionQuery = queryOptions({
  queryKey: ['session'],
  queryFn: () => call(endpoints.session),
  staleTime: Infinity,
});
