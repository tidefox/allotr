import type {
  InfiniteData,
  QueryClient,
  QueryExecuteOptions,
  InfiniteQueryExecuteOptions,
  QueryKey,
} from '@tanstack/react-query';

// A preload's way to ask for data: one query at a time, each after `gate` lets
// it through. The API runs on the interface's own thread, so this is what
// spreads the work out.

export interface Load {
  /** The data, or `undefined` when the read failed: the screen will ask again. */
  query<T, K extends QueryKey>(
    options: QueryExecuteOptions<T, Error, T, T, K>,
  ): Promise<T | undefined>;
  /** The first page of a list. */
  pages<T, K extends QueryKey, P>(
    options: InfiniteQueryExecuteOptions<T, Error, InfiniteData<T, P>, K, P>,
  ): Promise<void>;
}

/** Rejects to end the preload. */
export type Gate = () => Promise<void>;

/** Lets input and painting in before the next query. */
export const nextTask: Gate = () =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

export function createLoad(client: QueryClient, gate: Gate): Load {
  return {
    async query(options) {
      await gate();
      return client.query({ ...options, retry: false }).catch(() => undefined);
    },
    async pages(options) {
      await gate();
      await client
        .infiniteQuery({ ...options, retry: false })
        .catch(() => undefined);
    },
  };
}
