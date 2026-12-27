import { apiFetch } from './embed.tsx';
import { fetchProblem, NetworkError } from './api.ts';

// Getting a file out of the app. There is no server to link to, so the file
// is built here: a phone gets the share sheet ("Save to Files"), everything
// else a download.

export type SaveResult = 'shared' | 'downloaded' | 'cancelled';

/**
 * Hands `file` to the user. `win` is the window that was tapped, which may be
 * a pop-out: the permission to share belongs to it, and lasts only seconds.
 */
export async function saveFile(
  win: Window & typeof globalThis,
  file: Readonly<{ name: string; blob: Blob }>,
): Promise<SaveResult> {
  const { navigator: nav, document: doc } = win;
  if (win.matchMedia('(pointer: coarse)').matches) {
    const files = [new win.File([file.blob], file.name, file.blob)];
    // Older web views have no share sheet at all.
    const sharing = nav as Partial<Pick<Navigator, 'canShare' | 'share'>>;
    if (sharing.canShare?.call(nav, { files }) === true) {
      try {
        await sharing.share?.call(nav, { files, title: file.name });
        return 'shared';
      } catch (error) {
        // By name: an error of another window is not `instanceof` this one's.
        if ((error as { name?: unknown } | null)?.name === 'AbortError')
          return 'cancelled';
      }
    }
  }
  const url = win.URL.createObjectURL(file.blob);
  const link = doc.createElement('a');
  link.href = url;
  link.download = file.name;
  link.click();
  win.setTimeout(() => {
    win.URL.revokeObjectURL(url);
  }, 60_000);
  return 'downloaded';
}

/** The file a `GET` route answers with, under the name it gives it. */
export async function fetchFile(
  path: string,
): Promise<{ name: string; blob: Blob }> {
  let response: Response;
  try {
    response = await apiFetch(path, {
      headers: { 'x-allotr-client': 'web' },
    });
  } catch (cause) {
    throw new NetworkError(cause);
  }
  if (!response.ok) throw await fetchProblem(response);
  const disposition = response.headers.get('content-disposition') ?? '';
  const name = /filename="([^"]+)"/.exec(disposition)?.[1] ?? 'allotr-export';
  return { name, blob: await response.blob() };
}
