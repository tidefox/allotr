// Menus are popovers from 600 px and bottom sheets below (docs/ui.md §2.4).
// The width is the app frame's, not the viewport's.

export type MenuPresentation = 'popover' | 'sheet';

export function menuPresentation(frameWidth: number): MenuPresentation {
  return frameWidth >= 600 ? 'popover' : 'sheet';
}
