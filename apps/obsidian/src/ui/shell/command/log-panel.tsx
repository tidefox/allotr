import { useRef, useState } from 'react';
import { Dialog, Modal, ModalOverlay } from 'react-aria-components';
import { useFrameWidth } from '@/components/use-frame-width';
import { useKeyboardInset } from '@/components/use-keyboard-inset';
import { type EntryKind } from '@/features/quick-entry/draft';
import { blankInput, type PanelInput } from '@/features/quick-entry/panel';
import { cn } from '@/lib/utils';
import { t } from '@/messages/t';
import { grouped, LogForm, type Start } from './log-form.tsx';
import { closeNewForm, isPanelKind, useCommandState } from './store.ts';

// The log panel (ADR 0041, docs/ui.md §3): one place for an expense, income and a transfer
// that rises out of the command line at every width. The amount is first and
// takes typing at once; a note brings its usual account and category along;
// everything rarer is a switch inside.

const kindEdge: Record<EntryKind, string> = {
  expense: 'before:bg-negative',
  income: 'before:bg-positive',
  transfer: 'before:bg-text',
};
export function LogPanel() {
  const { newForm, newFormPreset, panelInput, returned, unfinished } =
    useCommandState();
  const isOpen = isPanelKind(newForm);
  const [overlay, setOverlay] = useState<HTMLDivElement | null>(null);
  const keyboard = useKeyboardInset(overlay);
  const wide = useFrameWidth() >= 600;
  const [kind, setKind] = useState<EntryKind>('expense');
  // What Escape or a tap outside would lose; handed over on closing.
  const typedRef = useRef<PanelInput | null>(null);
  // Each opening is a new form; the one on screen stays while it slides out.
  const [opening, setOpening] = useState({ open: false, id: 0, returned });
  if (
    opening.open !== isOpen ||
    // A new entry in the place of one that came back.
    (isOpen && opening.returned !== returned)
  )
    setOpening({ open: isOpen, id: opening.id + (isOpen ? 1 : 0), returned });

  const start = (): Start => {
    if (panelInput !== null)
      return {
        input: { ...panelInput, amount: grouped(panelInput.amount) },
        resumed: false,
        fromLine: returned === null,
        returned,
      };
    const asked = isPanelKind(newForm) ? newForm : 'expense';
    const { fromAccountId, intoAccountId } = newFormPreset;
    const plain = fromAccountId === undefined && intoAccountId === undefined;
    if (unfinished !== null && asked === 'expense' && plain)
      return { input: unfinished, resumed: true };
    return {
      input: {
        ...blankInput,
        kind: asked === 'split' ? 'expense' : asked,
        people: asked === 'split' ? [] : null,
        accountId:
          (asked === 'transfer' ? fromAccountId : intoAccountId) ?? null,
      },
      resumed: false,
    };
  };

  return (
    <ModalOverlay
      ref={setOverlay}
      isOpen={isOpen}
      onOpenChange={(open) => {
        if (!open) closeNewForm(typedRef.current);
      }}
      isDismissable
      className="frame shown-at-once fixed inset-0 z-50"
    >
      {({ isExiting }) => (
        <div className="scale" data-roomy={wide || undefined}>
          {/* The frame and the summary bar stay lit: the summary shows what
              the entry would leave. A phone has no room for either: the
              panel takes the whole screen and says it in its foot. */}
          <div
            data-exiting={isExiting || undefined}
            className="sheet-overlay absolute inset-x-0 top-[calc(var(--u)*11.5)] bottom-0 compact:top-0 medium:bottom-[calc(var(--u)*3.5)] medium:left-[calc(var(--u)*7.5)] wide:left-[calc(var(--u)*27.5)]"
          />
          <div
            className="pointer-events-none absolute inset-0 flex items-end overflow-hidden medium:bottom-[calc(var(--u)*3.5)] medium:left-[calc(var(--u)*7.5)] wide:left-[calc(var(--u)*27.5)]"
            // The panel stands on the on-screen keyboard, not behind it.
            style={keyboard === 0 ? undefined : { bottom: keyboard }}
          >
            <Modal className="sheet-panel pointer-events-auto flex max-h-[84dvh] w-full flex-col pt-1 compact:h-full compact:max-h-none">
              <Dialog
                aria-label={t('shell.log.title')}
                className={cn(
                  'relative flex min-h-0 flex-col bg-canvas compact:flex-1 text-text outline-none',
                  // Fields in the colour of the buttons beside them.
                  '[--well:var(--card)]',
                  'before:absolute before:inset-x-0 before:-top-1 before:h-1',
                  kindEdge[kind],
                )}
              >
                <LogForm
                  key={opening.id}
                  start={start}
                  onKind={setKind}
                  typedRef={typedRef}
                />
              </Dialog>
            </Modal>
          </div>
        </div>
      )}
    </ModalOverlay>
  );
}
