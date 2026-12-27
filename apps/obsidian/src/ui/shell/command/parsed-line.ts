import type { ParsedLineView } from '@allotr/shared';
import {
  queryOptions,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useCallback, useEffect, useState } from 'react';
import { call } from '@/lib/api';
import { endpoints } from '@/lib/endpoints';

// The live reading of the command line (docs/grammar.md). The parser runs in
// the plugin, so an answer takes milliseconds; the short wait only spares it
// the characters of a word typed fast.

const SETTLE_MS = 80;

const parseQuery = (line: string, defaultAccountId: string | undefined) =>
  queryOptions({
    queryKey: ['parse', line, defaultAccountId ?? null],
    queryFn: () =>
      call(endpoints.parseLine, { query: { line, defaultAccountId } }),
    staleTime: 0,
    gcTime: 10_000,
    retry: false,
    networkMode: 'always',
  });

export interface Reading {
  /** The latest reading; while `isCurrent` is false, of an earlier line. */
  readonly parsed: ParsedLineView | null;
  /** Whether it answers the line as it stands, so what it says was shown. */
  readonly isCurrent: boolean;
  /** Reads a line now, whatever is on screen. */
  readonly read: (line: string) => Promise<ParsedLineView>;
}

export function useReading(
  line: string,
  defaultAccountId: string | undefined,
): Reading {
  const queryClient = useQueryClient();
  const [asked, setAsked] = useState(line);
  useEffect(() => {
    const timer = setTimeout(() => {
      setAsked(line);
    }, SETTLE_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [line]);
  // A cleared line is a new one: nothing read before it is shown again.
  const blank = line.trim() === '';
  if (blank && asked !== line) setAsked(line);
  // Each line has its own key, so an answer that comes late is filed under
  // the line it belongs to and never shown for another.
  const query = useQuery({
    ...parseQuery(asked, defaultAccountId),
    enabled: asked.trim() !== '',
  });
  // While the next answer is on its way the last one stays.
  const [held, setHeld] = useState<ParsedLineView | null>(null);
  const parsed = blank ? null : (query.data ?? held);
  if (parsed !== held) setHeld(parsed);
  const read = useCallback(
    (text: string) => queryClient.query(parseQuery(text, defaultAccountId)),
    [queryClient, defaultAccountId],
  );
  return {
    parsed,
    isCurrent: !blank && asked === line && query.isSuccess,
    read,
  };
}
