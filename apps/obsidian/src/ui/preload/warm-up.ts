import type { QueryClient } from '@tanstack/react-query';
import { createLoad, type Gate, type Load } from './load.ts';

// Once the first screen is up, the other screens are read one step at a time
// while nothing else goes on, so that going to one shows it at once.

/** Each answers with a function that takes the request back. */
export interface Scheduler {
  idle(run: () => void): () => void;
  wait(ms: number, run: () => void): () => void;
}

export type WarmScreen = Readonly<{
  code?: () => Promise<unknown> | undefined;
  data: (load: Load) => Promise<void>;
}>;

/** Long enough for the first screen to draw and ask for what it shows. */
export const START_MS = 1000;
/** How soon to look again while something else goes on. */
export const RETRY_MS = 500;
/** WebKit has no `requestIdleCallback`. */
export const IDLE_FALLBACK_MS = 200;

type IdleWindow = Pick<typeof globalThis, 'setTimeout' | 'clearTimeout'> &
  Partial<
    Pick<typeof globalThis, 'requestIdleCallback' | 'cancelIdleCallback'>
  >;

export function browserScheduler(win: IdleWindow = window): Scheduler {
  const wait = (ms: number, run: () => void) => {
    const timer = win.setTimeout(run, ms);
    return () => {
      win.clearTimeout(timer);
    };
  };
  return {
    wait,
    idle(run) {
      if (win.requestIdleCallback === undefined)
        return wait(IDLE_FALLBACK_MS, run);
      const handle = win.requestIdleCallback(() => {
        run();
      });
      return () => {
        win.cancelIdleCallback?.(handle);
      };
    },
  };
}

const STOPPED = new Error('stopped');

export function startWarmUp({
  client,
  screens,
  scheduler,
  busy,
}: Readonly<{
  client: QueryClient;
  screens: readonly WarmScreen[];
  scheduler: Scheduler;
  /** The user is doing something, or nobody is looking. */
  busy: () => boolean;
}>): () => void {
  let stopped = false;
  let cancel: () => void = () => undefined;
  let abort: (reason: unknown) => void = () => undefined;

  const gate: Gate = () =>
    new Promise((resolve, reject) => {
      if (stopped) {
        reject(STOPPED);
        return;
      }
      abort = reject;
      const attempt = () => {
        if (busy() || client.isFetching() > 0 || client.isMutating() > 0)
          cancel = scheduler.wait(RETRY_MS, () => {
            cancel = scheduler.idle(attempt);
          });
        else resolve();
      };
      cancel = scheduler.idle(attempt);
    });

  const load = createLoad(client, gate);
  const run = async () => {
    for (const screen of screens) {
      await gate();
      // A screen that does not load now says so when it is opened.
      await screen.code?.()?.catch(() => undefined);
      await screen.data(load);
    }
  };
  cancel = scheduler.wait(START_MS, () => {
    run().catch((error: unknown) => {
      if (error !== STOPPED) console.warn('[allotr] preload failed', error);
    });
  });

  return () => {
    stopped = true;
    cancel();
    abort(STOPPED);
  };
}
