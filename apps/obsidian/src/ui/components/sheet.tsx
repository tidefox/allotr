import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useUNSAFE_PortalContext } from 'react-aria';
import { Dialog, Heading, Modal, ModalOverlay } from 'react-aria-components';
import { IconCloseLine } from '@/generated/icons';
import { cn } from '@/lib/utils';
import { OverlayScrollbar } from './overlay-scrollbar.tsx';
import { useFrameWidth } from './use-frame-width.ts';
import { useKeyboardInset } from './use-keyboard-inset.ts';

/**
 * A bottom sheet: a title bar on `chrome` over a `canvas` body that scrolls,
 * up to 84 % of the height (docs/ui.md §4). The page behind is dimmed by a
 * `backdrop-filter: brightness()` on the overlay (docs/ui.md §2.1): a filter
 * on what is behind, never a translucent surface. The slide and the dim
 * share one ease-in-out token pair (`--ease-sheet`, `--dur-sheet`) on enter
 * and on exit; React Aria keeps the overlay mounted while `data-exiting`
 * animations run.
 *
 * Most screens mount a sheet only while it is open (`isOpen` stays true and
 * the parent drops it), so there is no state change for React Aria to
 * animate. A sheet removed while open therefore leaves an inert copy of its
 * overlay that plays the same exit and then removes itself (`leaveGhost`).
 */
const GHOST_FALLBACK_MS = 800;

/**
 * An inert, id-less copy of an overlay that is being removed while open. It
 * carries `data-exiting`, so the same CSS plays the exit; it goes away when
 * that animation ends (or after a fallback, if none runs). It goes into the
 * container the sheets themselves open in: in a shadow root the page's own
 * `<body>` has none of the app's styles.
 */
function leaveGhost(overlay: HTMLElement, container: Element): HTMLElement {
  const ghost = overlay.cloneNode(true) as HTMLElement;
  for (const node of [ghost, ...ghost.querySelectorAll('.sheet-panel')]) {
    node.removeAttribute('data-entering');
    node.setAttribute('data-exiting', 'true');
  }
  for (const node of ghost.querySelectorAll('[id]')) node.removeAttribute('id');
  ghost.setAttribute('inert', '');
  ghost.setAttribute('aria-hidden', 'true');
  const remove = () => {
    ghost.remove();
  };
  ghost.addEventListener('animationend', (event) => {
    if (event.target === ghost) remove();
  });
  window.setTimeout(remove, GHOST_FALLBACK_MS);
  container.append(ghost);
  return ghost;
}

export function Sheet({
  isOpen,
  onOpenChange,
  title,
  named = false,
  closeLabel = 'Close',
  className,
  children,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  title?: string;
  /** The title is a name the user gave, so it takes the text face. */
  named?: boolean;
  closeLabel?: string;
  className?: string;
  children: ReactNode;
}) {
  const roomy = useFrameWidth() >= 600;
  const [overlay, setOverlay] = useState<HTMLDivElement | null>(null);
  const keyboard = useKeyboardInset(overlay);
  const ghost = useRef<HTMLElement | null>(null);
  const { getContainer } = useUNSAFE_PortalContext();
  useLayoutEffect(() => {
    // Effects run twice at once in development: drop the copy of the first
    // simulated removal.
    ghost.current?.remove();
    ghost.current = null;
    return () => {
      // Skip a sheet that is gone already, or leaving through React Aria's
      // own exit (a sheet whose `isOpen` turned false).
      if (overlay === null || !overlay.isConnected) return;
      if (overlay.hasAttribute('data-exiting')) return;
      ghost.current = leaveGhost(overlay, getContainer?.() ?? document.body);
    };
  }, [overlay, getContainer]);
  return (
    <ModalOverlay
      ref={setOverlay}
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      isDismissable
      className="sheet-overlay fixed inset-0 z-50 flex items-end justify-center"
      // The sheet stands on the on-screen keyboard, not behind it.
      style={{ paddingBottom: keyboard }}
    >
      {/* The limit sits here, not on the dialog: the plugin build turns `dvh`
          into a percentage, which needs a parent with a height of its own. */}
      <Modal className="sheet-panel flex max-h-[84dvh] w-full max-w-[calc(var(--u)*68)] flex-col">
        <Dialog
          aria-label={title ?? 'Sheet'}
          className={cn(
            // A sheet is its own frame: its content answers to its width, and
            // its sizes to the app's.
            'frame flex min-h-0 flex-col bg-canvas text-text outline-none',
            className,
          )}
        >
          <div className="scale" data-roomy={roomy || undefined}>
            <div className="flex h-strip shrink-0 items-center gap-2 bg-raised pl-pad">
              {title === undefined ? null : (
                <Heading
                  slot="title"
                  className={cn(
                    'min-w-0 flex-1 truncate font-semibold',
                    named && 'font-ui',
                  )}
                >
                  {title}
                </Heading>
              )}
              <button
                type="button"
                aria-label={closeLabel}
                onClick={() => {
                  onOpenChange(false);
                }}
                className="press ml-auto flex size-strip items-center justify-center"
              >
                <IconCloseLine className="size-4" />
              </button>
            </div>
            <OverlayScrollbar label={title ?? 'Sheet'} className="flex-1">
              {children}
            </OverlayScrollbar>
          </div>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}
