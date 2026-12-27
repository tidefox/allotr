import type {
  CoverPreviewBody,
  CoverPreviewView,
  CreateIouBody,
} from '@allotr/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import {
  coverPreviewOptions,
  coverRequest,
} from '@/features/budget/cover-preview';
import { iouCoverPreview } from '@/lib/ious';
import type { PanelInput, PanelResult } from './panel.ts';

// What the entry would leave, before it is saved. The API answers this for an
// expense in one category and for a bill shared with people (docs/domain.md
// "Cover"); for the rest there is no preview, and nothing is guessed.

export type PreviewRequest =
  | { readonly type: 'entry'; readonly body: CoverPreviewBody }
  | { readonly type: 'iou'; readonly body: CreateIouBody };

export function previewRequest(
  input: PanelInput,
  result: PanelResult,
): PreviewRequest | null {
  // The preview reads an expense as the user's own, one-off spending.
  if (!result.ok || input.outside || input.monthly) return null;
  if (result.request.type === 'iou') return result.request;
  const body = coverRequest(result.request.body);
  return body === null ? null : { type: 'entry', body };
}

const SETTLE_MS = 150;

const idle = {
  queryKey: ['today', 'budgets', 'cover-preview', null],
  queryFn: (): Promise<CoverPreviewView | null> => Promise.resolve(null),
};

const iouOptions = (body: CreateIouBody) => ({
  queryKey: ['today', 'ious', 'cover-preview', JSON.stringify(body)],
  queryFn: () => iouCoverPreview(body),
  staleTime: 10_000,
  // The preview is advice: when it fails, saving does not wait for retries.
  retry: false,
  networkMode: 'always' as const,
});

/**
 * The server's preview for `request`, asked once typing pauses. `settled` is
 * false while the answer on hand belongs to an earlier request.
 */
export function usePreview(request: PreviewRequest | null): {
  readonly preview: CoverPreviewView | null;
  readonly settled: boolean;
} {
  const key = JSON.stringify(request);
  const [asked, setAsked] = useState(request);
  useEffect(() => {
    const timer = setTimeout(() => {
      setAsked(request);
    }, SETTLE_MS);
    return () => {
      clearTimeout(timer);
    };
    // The key stands for the request's content.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const query = useQuery<CoverPreviewView | null>({
    ...(asked === null
      ? idle
      : asked.type === 'iou'
        ? iouOptions(asked.body)
        : coverPreviewOptions(asked.body)),
    placeholderData: keepPreviousData,
  });
  if (request === null) return { preview: null, settled: true };
  return {
    preview: query.data ?? null,
    settled: JSON.stringify(asked) === key && !query.isPlaceholderData,
  };
}
