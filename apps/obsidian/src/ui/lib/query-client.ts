import {
  QueryClient,
  type QueryKey,
  type QueryExecuteOptions,
} from '@tanstack/react-query';
import { ApiError, NetworkError } from './api.ts';

const MAX_RETRIES = 2;
/**
 * How long a read is kept once no screen shows it, so that going back, or to a
 * screen read ahead, draws at once. Lists keep what was read: first pages.
 */
const KEEP_MS = 30 * 60_000;

/** Failures where asking again later can help. */
function isTransient(error: unknown): boolean {
  if (error instanceof NetworkError) return true;
  return (
    error instanceof ApiError && (error.status >= 500 || error.status === 429)
  );
}

/** Reads retry only when trying again can help; writes never retry. */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  return failureCount < MAX_RETRIES && isTransient(error);
}

/** Fresh data when the API answers, otherwise what is cached. */
export async function queryOrCached<T, K extends QueryKey>(
  client: QueryClient,
  options: QueryExecuteOptions<T, Error, T, T, K>,
): Promise<T> {
  try {
    return await client.query(options);
  } catch (error) {
    const cached = client.getQueryData<T>(options.queryKey);
    if (cached === undefined || !isTransient(error)) throw error;
    return cached;
  }
}

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { staleTime: 30_000, gcTime: KEEP_MS, retry: shouldRetry },
      // Writes go to the in-process API at once; there is no connection to
      // wait for.
      mutations: { retry: false, networkMode: 'always' },
    },
  });
}
