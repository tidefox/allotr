import { useSyncExternalStore } from 'react';

// The entry logged a moment ago, so that its new row can light up. Only an
// entry logged here: not one that syncs in, or that more rows bring along.

/** Long enough for the lists to be read again; a later visit finds nothing. */
const FRESH_MS = 2000;

let fresh: string | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

function set(id: string | null) {
  fresh = id;
  for (const listener of listeners) listener();
}

export function markFresh(id: string): void {
  clearTimeout(timer);
  timer = setTimeout(() => {
    set(null);
  }, FRESH_MS);
  set(id);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useIsFresh(id: string): boolean {
  return useSyncExternalStore(subscribe, () => fresh === id);
}
