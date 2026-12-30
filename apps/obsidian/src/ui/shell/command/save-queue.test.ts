import { describe, expect, it } from 'vitest';
import { inTurn, isSaving } from './save-queue.ts';

describe('inTurn', () => {
  it('runs one save after the other, also after a failed one', async () => {
    const order: string[] = [];
    let release = (): void => undefined;
    const first = inTurn(async () => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      order.push('first');
      throw new Error('refused');
    });
    const second = inTurn(() => {
      order.push('second');
      return Promise.resolve();
    });
    expect(isSaving()).toBe(true);
    expect(order).toEqual([]);
    await Promise.resolve();
    release();
    await expect(first).rejects.toThrow('refused');
    await second;
    expect(order).toEqual(['first', 'second']);
    expect(isSaving()).toBe(false);
  });
});
