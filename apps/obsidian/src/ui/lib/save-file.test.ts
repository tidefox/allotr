import { afterEach, describe, expect, it, vi } from 'vitest';
import { setApiTransport } from './embed.tsx';
import { ApiError } from './api.ts';
import { fetchFile, saveFile } from './save-file.ts';

const file = { name: 'ledger.json', blob: new Blob(['{}']) };

/** A window with only what saving a file touches. */
function fakeWindow(coarse: boolean, navigator: object) {
  const link = { href: '', download: '', click: vi.fn() };
  const win = {
    navigator,
    File,
    URL: { createObjectURL: () => 'blob:1', revokeObjectURL: vi.fn() },
    document: { createElement: () => link },
    matchMedia: () => ({ matches: coarse }),
    setTimeout: vi.fn(),
  } as unknown as Window & typeof globalThis;
  return { win, link };
}

describe('saveFile', () => {
  it('downloads with a mouse, even where sharing works', async () => {
    const share = vi.fn();
    const { win, link } = fakeWindow(false, { canShare: () => true, share });
    expect(await saveFile(win, file)).toBe('downloaded');
    expect(link).toMatchObject({ href: 'blob:1', download: 'ledger.json' });
    expect(link.click).toHaveBeenCalledOnce();
    expect(share).not.toHaveBeenCalled();
  });

  it('opens the share sheet on a phone', async () => {
    const share = vi.fn(() => Promise.resolve());
    const { win, link } = fakeWindow(true, { canShare: () => true, share });
    expect(await saveFile(win, file)).toBe('shared');
    expect(link.click).not.toHaveBeenCalled();
  });

  it('saves nothing when the share sheet is closed', async () => {
    const share = () =>
      Promise.reject(new DOMException('closed', 'AbortError'));
    const { win, link } = fakeWindow(true, { canShare: () => true, share });
    expect(await saveFile(win, file)).toBe('cancelled');
    expect(link.click).not.toHaveBeenCalled();
  });

  it('downloads on a phone without a share sheet', async () => {
    const { win } = fakeWindow(true, {});
    expect(await saveFile(win, file)).toBe('downloaded');
  });
});

describe('fetchFile', () => {
  afterEach(() => {
    setApiTransport(undefined);
  });

  it('takes the name from the answer', async () => {
    setApiTransport(() =>
      Promise.resolve(
        new Response('a,b', {
          headers: { 'content-disposition': 'attachment; filename="x.csv"' },
        }),
      ),
    );
    const { name, blob } = await fetchFile('/v1/export?format=csv');
    expect([name, await blob.text()]).toEqual(['x.csv', 'a,b']);
  });

  it('throws the problem the API answers with', async () => {
    setApiTransport(() => Promise.resolve(new Response('', { status: 500 })));
    await expect(fetchFile('/v1/export')).rejects.toBeInstanceOf(ApiError);
  });
});
