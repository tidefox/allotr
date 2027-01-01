import { createContext, use, useState } from 'react';

// Whether marks fill as they appear (docs/ui.md §5). They do when a page, or
// a period of it, is on screen for the first time, and only until the user
// does something: after that everything is there at once.

export type FirstLook = Readonly<{
  /** The page and its period. */
  page: string;
  /** What appears now fills. */
  fills: () => boolean;
  /** The user did something. */
  touch: () => void;
}>;

export function firstLook(page: string, isNew: boolean): FirstLook {
  let fresh = isNew;
  return {
    page,
    fills: () => fresh,
    touch: () => {
      fresh = false;
    },
  };
}

/** What is outside a page, such as the summary bar, fills as it appears. */
export const FirstLookContext = createContext<FirstLook>(firstLook('', true));

/**
 * Whether the mark fills, decided as it appears and again when the page turns
 * to another period. `look` is a key for the part that fills, so that it does.
 */
export function useFill(): Readonly<{ fills: boolean; look: string }> {
  const look = use(FirstLookContext);
  const [own, setOwn] = useState(() => ({ look, fills: look.fills() }));
  if (own.look === look) return { fills: own.fills, look: look.page };
  const fills = look.fills();
  setOwn({ look, fills });
  return { fills, look: look.page };
}
