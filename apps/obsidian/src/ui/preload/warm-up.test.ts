import { queryOptions } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '@/lib/query-client';
import { QUIET_MS, trackActivity } from './activity.ts';
import {
  browserScheduler,
  IDLE_FALLBACK_MS,
  RETRY_MS,
  START_MS,
  startWarmUp,
  type Scheduler,
  type WarmScreen,
} from './warm-up.ts';

/** A scheduler the test drives: nothing runs until it says so. */
function manual() {
  const jobs: { ms: number; run: () => void }[] = [];
  const add = (ms: number, run: () => void) => {
    const job = { ms, run };
    jobs.push(job);
    return () => {
      const at = jobs.indexOf(job);
      if (at !== -1) jobs.splice(at, 1);
    };
  };
  const scheduler: Scheduler = {
    idle: (run) => add(0, run),
    wait: (ms, run) => add(ms, run),
  };
  const settle = () =>
    new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  return {
    scheduler,
    jobs,
    /** Runs the next thing scheduled, and what follows from it. */
    async next() {
      jobs.shift()?.run();
      await settle();
    },
    async drain(limit = 50) {
      for (let i = 0; i < limit && jobs.length > 0; i++) await this.next();
    },
  };
}

function screen(name: string, log: string[]): WarmScreen {
  return {
    code: () => {
      log.push(`${name} code`);
      return Promise.resolve();
    },
    data: async (load) => {
      await load.query(
        queryOptions({
          queryKey: [name],
          queryFn: () => {
            log.push(`${name} data`);
            return Promise.resolve(name);
          },
        }),
      );
    },
  };
}

function start(busy: () => boolean = () => false) {
  const log: string[] = [];
  const client = createQueryClient();
  const clock = manual();
  const stop = startWarmUp({
    client,
    screens: [screen('a', log), screen('b', log)],
    scheduler: clock.scheduler,
    busy,
  });
  return { log, client, clock, stop };
}

describe('startWarmUp', () => {
  it('waits for the first screen before it begins', () => {
    const { log, clock } = start();
    expect(clock.jobs.map((job) => job.ms)).toEqual([START_MS]);
    expect(log).toEqual([]);
  });

  it('takes one step for each idle moment, code before data', async () => {
    const { log, clock } = start();
    await clock.next(); // the start
    await clock.next();
    expect(log).toEqual(['a code']);
    await clock.next();
    expect(log).toEqual(['a code', 'a data']);
    await clock.next();
    expect(log).toEqual(['a code', 'a data', 'b code']);
    await clock.drain();
    expect(log).toEqual(['a code', 'a data', 'b code', 'b data']);
    expect(clock.jobs).toEqual([]);
  });

  it('pauses while the user is busy and goes on after', async () => {
    let busy = true;
    const { log, clock } = start(() => busy);
    await clock.next();
    await clock.next();
    expect(clock.jobs.map((job) => job.ms)).toEqual([RETRY_MS]);
    await clock.drain(6);
    expect(log).toEqual([]);
    busy = false;
    await clock.drain();
    expect(log).toHaveLength(4);
  });

  it('pauses while another request runs', async () => {
    const { log, client, clock } = start();
    let answer: (value: string) => void = () => undefined;
    const other = client.query({
      queryKey: ['other'],
      queryFn: () =>
        new Promise<string>((resolve) => {
          answer = resolve;
        }),
    });
    await clock.drain(6);
    expect(log).toEqual([]);
    answer('done');
    await other;
    await clock.drain();
    expect(log).toHaveLength(4);
  });

  it('stops for good when asked', async () => {
    const { log, clock, stop } = start();
    await clock.next();
    await clock.next();
    stop();
    expect(clock.jobs).toEqual([]);
    await clock.drain();
    expect(log).toEqual(['a code']);
  });

  it('never begins when stopped first', async () => {
    const { log, clock, stop } = start();
    stop();
    await clock.drain();
    expect(log).toEqual([]);
  });
});

describe('browserScheduler', () => {
  it('uses a timer where there is no idle callback', () => {
    vi.useFakeTimers();
    const run = vi.fn();
    browserScheduler({ setTimeout, clearTimeout }).idle(run);
    vi.advanceTimersByTime(IDLE_FALLBACK_MS - 1);
    expect(run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(run).toHaveBeenCalledTimes(1);
    const dropped = vi.fn();
    browserScheduler({ setTimeout, clearTimeout }).idle(dropped)();
    vi.advanceTimersByTime(IDLE_FALLBACK_MS);
    expect(dropped).not.toHaveBeenCalled();
    vi.useRealTimers();
  });
});

describe('trackActivity', () => {
  it('counts the user as busy for a moment after a key', () => {
    const target = new EventTarget();
    let now = 10_000;
    const activity = trackActivity(target, () => now);
    expect(activity.active()).toBe(false);
    target.dispatchEvent(new Event('keydown'));
    now += QUIET_MS - 1;
    expect(activity.active()).toBe(true);
    now += 1;
    expect(activity.active()).toBe(false);
    activity.dispose();
    target.dispatchEvent(new Event('keydown'));
    expect(activity.active()).toBe(false);
  });
});
