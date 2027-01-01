import { useNavigate } from '@tanstack/react-router';
import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { Dialog, Modal, ModalOverlay } from 'react-aria-components';
import { ScrollCubes } from '@/components/overlay-scrollbar';
import { useFrameWidth } from '@/components/use-frame-width';
import { useKeyboardInset } from '@/components/use-keyboard-inset';
import { deviceStorage } from '@/features/quick-entry/last-used';
import { IconCloseLine } from '@/generated/icons';
import { useDevicePref, useEffectiveMotion } from '@/lib/device-prefs';
import { readShortcutsEnabled, saveShortcutsEnabled } from '@/lib/shortcuts';
import { cn } from '@/lib/utils';
import { t } from '@/messages/t';
import {
  filterItems,
  paletteItems,
  type PaletteAction,
  type PaletteGroup,
  type PaletteItem,
} from './palette-items.ts';
import { closePalette, openNewForm, useCommandState } from './store.ts';
import { useUndoLogged } from './use-log.ts';

/** The command palette: `:`, `commands` in the title strip, `›` on a phone. */
export function Palette() {
  const { palette } = useCommandState();
  const [overlay, setOverlay] = useState<HTMLDivElement | null>(null);
  const keyboard = useKeyboardInset(overlay);
  const wide = useFrameWidth() >= 600;
  return (
    <ModalOverlay
      ref={setOverlay}
      isOpen={palette}
      onOpenChange={(open) => {
        if (!open) closePalette();
      }}
      isDismissable
      // The dim goes with the palette.
      className="frame sheet-overlay fixed inset-0 z-50 [--dur-overlay:var(--dur-snap)]"
    >
      <div className="scale" data-roomy={wide || undefined}>
        <div
          className="pointer-events-none absolute inset-0 flex justify-center compact:items-end medium:pt-16"
          style={{ bottom: keyboard }}
        >
          <Modal
            className={cn(
              'shown-at-once pointer-events-auto flex max-h-[84dvh] min-h-0 w-full max-w-[calc(var(--u)*84)] flex-col',
              wide && 'h-fit',
            )}
          >
            <Dialog
              aria-label={t('shell.palette.open')}
              className="enter-snap flex min-h-0 origin-top flex-col bg-canvas text-text outline-none compact:origin-bottom"
            >
              <PaletteList wide={wide} />
            </Dialog>
          </Modal>
        </div>
      </div>
    </ModalOverlay>
  );
}

function PaletteList({ wide }: { wide: boolean }) {
  const { lastLogged } = useCommandState();
  const navigate = useNavigate();
  const undo = useUndoLogged();
  const [hints, setHints] = useDevicePref('hints');
  const [, setMotion] = useDevicePref('motion');
  const motion = useEffectiveMotion() === 'full';
  const [shortcuts, setShortcuts] = useState(() =>
    readShortcutsEnabled(deviceStorage()),
  );
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const id = useId();

  const found = filterItems(
    paletteItems({ lastLogged, hints: hints === 'on', motion, shortcuts }),
    query,
  );
  const text = query.trim();
  const items: PaletteItem[] =
    text === ''
      ? found
      : [
          ...found,
          {
            id: 'find',
            group: 'find',
            label: t('shell.palette.find', { text }),
            words: '',
            action: {
              type: 'go',
              to: `/transactions?period=all&q=${encodeURIComponent(text)}`,
            },
          },
        ];
  const selected = Math.min(active, items.length - 1);

  const run = (action: PaletteAction) => {
    switch (action.type) {
      case 'new':
        // Opening a form closes the palette with it.
        openNewForm(action.kind);
        return;
      case 'undo':
        void undo();
        break;
      case 'go':
        void navigate({ href: action.to });
        break;
      case 'toggle':
        if (action.what === 'hints') setHints(hints === 'on' ? 'off' : 'on');
        else {
          saveShortcutsEnabled(deviceStorage(), !shortcuts);
          setShortcuts(!shortcuts);
        }
        break;
      case 'motion':
        setMotion(action.to);
        break;
    }
    closePalette();
  };
  const optionId = (index: number) => `${id}-${String(index)}`;
  const moveTo = (index: number) => {
    setActive(index);
    list.current
      ?.querySelectorAll('[role=option]')
      [index]?.scrollIntoView({ block: 'nearest' });
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing || items.length === 0) return;
    const to =
      event.key === 'ArrowDown'
        ? (selected + 1) % items.length
        : event.key === 'ArrowUp'
          ? (selected - 1 + items.length) % items.length
          : event.key === 'PageDown'
            ? Math.min(items.length - 1, selected + 8)
            : event.key === 'PageUp'
              ? Math.max(0, selected - 8)
              : null;
    if (to !== null) {
      event.preventDefault();
      moveTo(to);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const item = items[selected];
      if (item !== undefined) run(item.action);
    }
  };

  const groups = [...new Set(items.map((item) => item.group))];
  return (
    <>
      <div className="flex h-10 shrink-0 items-stretch bg-raised">
        <span
          aria-hidden="true"
          className="flex items-center pr-2 pl-pad font-bold text-primary"
        >
          :
        </span>
        <input
          autoFocus
          role="combobox"
          aria-label={t('shell.palette.label')}
          aria-expanded="true"
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-activedescendant={
            selected === -1 ? undefined : optionId(selected)
          }
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          enterKeyHint="go"
          value={query}
          placeholder={t('shell.palette.placeholder')}
          onChange={(event) => {
            setQuery(event.target.value);
            moveTo(0);
          }}
          onKeyDown={onKeyDown}
          className="field min-w-0 flex-1 placeholder:text-text-muted"
        />
        <button
          type="button"
          aria-label={t('shell.command.close')}
          onClick={closePalette}
          className="press flex min-w-10 items-center justify-center px-4 text-text-muted compact:px-0"
        >
          {wide ? '[esc]' : <IconCloseLine className="size-4" />}
        </button>
      </div>
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          ref={list}
          id={`${id}-list`}
          role="listbox"
          aria-label={t('shell.palette.open')}
          className="scroll min-h-0 flex-1 py-1"
        >
          {groups.map((group) => (
            <Group
              key={group}
              group={group}
              id={`${id}-${group}`}
              items={items}
              selected={selected}
              optionId={optionId}
              onPoint={setActive}
              onRun={run}
            />
          ))}
        </div>
        <ScrollCubes of={list} />
      </div>
      <p role="status" className="sr-only">
        {found.length === 0 ? t('shell.palette.none') : ''}
      </p>
    </>
  );
}

function Group({
  group,
  id,
  items,
  selected,
  optionId,
  onPoint,
  onRun,
}: {
  group: PaletteGroup;
  id: string;
  items: readonly PaletteItem[];
  selected: number;
  optionId: (index: number) => string;
  onPoint: (index: number) => void;
  onRun: (action: PaletteAction) => void;
}) {
  return (
    <div role="group" aria-labelledby={id}>
      <div id={id} className="px-pad text-primary">
        {t(`shell.palette.groups.${group}`)}
      </div>
      {items.map((item, index) =>
        item.group !== group ? null : (
          <div
            key={item.id}
            id={optionId(index)}
            role="option"
            aria-selected={index === selected}
            // The focus stays in the field; the row is only pressed.
            onPointerDown={(event) => {
              event.preventDefault();
            }}
            onPointerMove={(event) => {
              if (event.pointerType === 'mouse' && index !== selected)
                onPoint(index);
            }}
            onClick={() => {
              onRun(item.action);
            }}
            className={cn(
              'flex h-row cursor-pointer items-center gap-2 px-pad',
              index === selected && 'bg-primary text-on-primary',
            )}
          >
            <span className="min-w-0 flex-1 truncate">{item.label}</span>
            {item.hint === undefined ? null : (
              <kbd
                aria-hidden="true"
                className={cn(
                  'shrink-0 compact:hidden',
                  index !== selected && 'text-text-muted',
                )}
              >
                {item.hint}
              </kbd>
            )}
          </div>
        ),
      )}
    </div>
  );
}
