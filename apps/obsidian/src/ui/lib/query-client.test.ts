import { onlineManager, QueryClient } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { ApiError, NetworkError } from './api.ts';
import {
  createQueryClient,
  queryOrCached,
  shouldRetry,
} from './query-client.ts';

const problem = (status: number) =>
  new ApiError({ type: 'about:blank', title: 'T', status });

describe('shouldRetry', () => {
  it('retries network failures, 5xx and 429 at most twice', () => {
    for (const error of [new NetworkError(null), problem(503), problem(429)]) {
      expect(shouldRetry(0, error)).toBe(true);
      expect(shouldRetry(1, error)).toBe(true);
      expect(shouldRetry(2, error)).toBe(false);
    }
  });

  it('never retries other client errors or invalid responses', () => {
    for (const error of [400, 401, 403, 404, 409].map(problem))
      expect(shouldRetry(0, error)).toBe(false);
    expect(shouldRetry(0, new Error('schema mismatch'))).toBe(false);
  });
});

describe('createQueryClient', () => {
  it('does not retry mutations, and runs them while offline', async () => {
    const client = createQueryClient();
    const mutationFn = vi.fn(() => Promise.reject(problem(503)));
    onlineManager.setOnline(false);
    try {
      await client
        .getMutationCache()
        .build(client, { mutationFn })
        .execute(undefined)
        .catch(() => undefined);
    } finally {
      onlineManager.setOnline(true);
    }
    expect(mutationFn).toHaveBeenCalledTimes(1);
  });
});

describe('queryOrCached', () => {
  const options = {
    queryKey: ['thing'],
    queryFn: () => Promise.reject(new NetworkError(null)),
    staleTime: 0,
    retry: false,
  } as const;

  it('keeps the cached value when a refetch cannot reach the server', async () => {
    const client = new QueryClient();
    client.setQueryData(['thing'], 'cached', { updatedAt: 0 });
    await expect(queryOrCached(client, options)).resolves.toBe('cached');
  });

  it('keeps the cached value when the server fails', async () => {
    const client = new QueryClient();
    client.setQueryData(['thing'], 'cached', { updatedAt: 0 });
    await expect(
      queryOrCached(client, {
        ...options,
        queryFn: () => Promise.reject(problem(503)),
      }),
    ).resolves.toBe('cached');
  });

  it('rethrows a 401 even with a cached value', async () => {
    const client = new QueryClient();
    client.setQueryData(['thing'], 'cached', { updatedAt: 0 });
    await expect(
      queryOrCached(client, {
        ...options,
        queryFn: () => Promise.reject(problem(401)),
      }),
    ).rejects.toBeInstanceOf(ApiError);
  });

  it('rethrows when nothing is cached', async () => {
    await expect(
      queryOrCached(new QueryClient(), options),
    ).rejects.toBeInstanceOf(NetworkError);
  });
});
