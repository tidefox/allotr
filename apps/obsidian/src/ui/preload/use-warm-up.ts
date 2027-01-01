import { useQueryClient } from '@tanstack/react-query';
import { useEffect, type RefObject } from 'react';
import { useEmbed } from '@/lib/embed';
import { setupQuery } from '@/lib/setup';
import { trackActivity } from './activity.ts';
import { screensToWarm } from './screens-to-warm.ts';
import { browserScheduler, startWarmUp } from './warm-up.ts';

/** Reads the other screens ahead, once for as long as the shell is up. */
export function useWarmUp(frame: RefObject<HTMLElement | null>): void {
  const client = useQueryClient();
  const { keyTarget } = useEmbed();
  useEffect(() => {
    const activity = trackActivity(keyTarget ?? window, () => Date.now());
    const stop = startWarmUp({
      client,
      screens: screensToWarm,
      scheduler: browserScheduler(),
      busy: () =>
        activity.active() ||
        // The view's own document: it may be in a window of its own.
        frame.current?.ownerDocument.hidden !== false ||
        // A new ledger has nothing to read ahead.
        client.getQueryData(setupQuery.queryKey)?.finished === false,
    });
    return () => {
      stop();
      activity.dispose();
    };
  }, [client, keyTarget, frame]);
}
