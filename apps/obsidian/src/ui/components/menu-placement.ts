// Menus are popovers from 600 px and bottom sheets below (docs/ui.md §2.4).
// The width is the app frame's, not the viewport's.

export type MenuPresentation = 'popover' | 'sheet';

export function menuPresentation(frameWidth: number): MenuPresentation {
  return frameWidth >= 600 ? 'popover' : 'sheet';
}

/** A menu button's side of the trigger. */
export type MenuSide = 'bottom' | 'top';
export type MenuPlacement = `${MenuSide} ${'start' | 'end'}`;

/**
 * Which way a popover menu grows: towards the middle of the app. React Aria
 * takes its right limit from the window, and our overlay container starts at
 * the app's left edge, so a `start` menu on the right would run off the app.
 * Centres are in the same coordinates, whichever they are.
 */
export function menuPlacement(
  side: MenuSide,
  triggerCentre: number,
  appCentre: number,
): MenuPlacement {
  return `${side} ${triggerCentre > appCentre ? 'end' : 'start'}`;
}
