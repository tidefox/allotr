import { createContext } from 'react';

/**
 * `plain`: on `card`. `primary`: the one main action of a form or strip.
 * `danger`: `plain` with a `negative` label. `bare`: a `primary` label on the
 * pane, for the actions of a title bar and links in text.
 */
export type ButtonKind = 'plain' | 'primary' | 'danger' | 'bare';

/** What a `Button` is when it does not say; a title bar makes it `bare`. */
export const ButtonKindContext = createContext<ButtonKind>('plain');
