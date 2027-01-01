import { useRouterState } from '@tanstack/react-router';
import { useState } from 'react';
import { firstLook, type FirstLook } from '@/components/first-look';

/** The page on screen, and whether it is there for the first time. */
export function useLook(): FirstLook {
  // From the matches, which change together with the screen; the location is
  // ahead of it.
  const page = useRouterState({
    select: ({ matches }) => {
      const match = matches.at(-1);
      const { period } = (match?.search ?? {}) as { period?: unknown };
      return `${match?.pathname ?? ''} ${typeof period === 'string' ? period : ''}`;
    },
  });
  const [{ look, seen }, setState] = useState(() => ({
    look: firstLook(page, true),
    seen: new Set([page]),
  }));
  if (look.page === page) return look;
  const next = firstLook(page, !seen.has(page));
  setState({ look: next, seen: new Set([...seen, page]) });
  return next;
}
