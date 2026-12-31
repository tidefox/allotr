import {
  useLayoutEffect,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from 'react';
import {
  Button,
  Header,
  Menu as AriaMenu,
  MenuItem as AriaMenuItem,
  MenuSection as AriaMenuSection,
  MenuTrigger,
  Popover,
  Separator,
  type Selection,
} from 'react-aria-components';
import {
  IconArrowDownSLine,
  IconArrowUpSLine,
  IconCheckLine,
  type IconProps,
} from '@/generated/icons';
import { cn } from '@/lib/utils';
import {
  buttonClass,
  SettingRowFace,
  menuButtonClass,
  settingRowClass,
  stripButtonClass,
} from './buttons.tsx';
import {
  menuPlacement,
  menuPresentation,
  type MenuSide,
} from './menu-placement.ts';
import { ScrollCubes } from './overlay-scrollbar.tsx';
import { Sheet } from './sheet.tsx';
import { useFrameWidth } from './use-frame-width.ts';

// A menu is a popover from 600 px and a bottom sheet below (docs/ui.md §4).
// The items are the same React Aria menu in both, one row (`h-row`) tall.
// Nested fold groups are not implemented.

/** The panel of a popover: a pane with an edge, since it lies over others. */
export const popoverClass =
  'enter-pop min-w-[var(--trigger-width)] border border-outline bg-canvas text-text';

export type MenuItemProps = {
  id: string;
  label: string;
  /** The label is a name the user gave, so it takes the text face. */
  named?: boolean;
  icon?: ComponentType<IconProps>;
  /** A key hint on the right, for example `f`. */
  hint?: string;
  /** A figure on the right, for example an account's balance. */
  detail?: ReactNode;
  destructive?: boolean;
  /** A subcategory-style row, set in from its parent. */
  indent?: boolean;
  /** Shown muted, and skipped: the action does not apply right now. */
  disabled?: boolean;
  onAction?: () => void;
};

export function MenuItem({
  id,
  label,
  named = false,
  icon: Icon,
  hint,
  detail,
  destructive = false,
  indent = false,
  disabled = false,
  onAction,
}: MenuItemProps) {
  return (
    <AriaMenuItem
      id={id}
      textValue={label}
      isDisabled={disabled}
      {...(onAction === undefined ? {} : { onAction })}
      className={cn(
        'press flex min-h-row items-center gap-2 px-pad outline-none focus:bg-card',
        destructive && 'text-negative',
        disabled && 'cursor-not-allowed text-text-muted hover:bg-transparent',
        indent && 'pl-8',
      )}
    >
      {({ selectionMode, isSelected }) => (
        <>
          {selectionMode === 'none' ? null : (
            <span className="flex size-4 shrink-0 items-center justify-center">
              {isSelected ? (
                <IconCheckLine className="size-4 text-primary" />
              ) : null}
            </span>
          )}
          {Icon === undefined ? null : (
            <Icon className="size-4 shrink-0 text-text-muted" />
          )}
          <span className={cn('min-w-0 flex-1 truncate', named && 'font-ui')}>
            {label}
          </span>
          {detail === undefined ? null : (
            <span className="shrink-0 text-text-muted">{detail}</span>
          )}
          {hint === undefined ? null : (
            <kbd className="shrink-0 text-text-muted">{hint}</kbd>
          )}
        </>
      )}
    </AriaMenuItem>
  );
}

/** Checkbox row: use inside a menu with `selectionMode="multiple"`. */
export const MenuCheckItem = MenuItem;
/** Radio row: use inside a menu with `selectionMode="single"`. */
export const MenuRadioItem = MenuItem;

export function MenuSection({
  title,
  note = false,
  children,
}: {
  title?: string;
  /** The title is a sentence of explanation, not a group name. */
  note?: boolean;
  children: ReactNode;
}) {
  return (
    <AriaMenuSection>
      {title === undefined ? null : (
        <Header
          className={cn('px-pad pt-2 text-text-muted', note && 'font-ui')}
        >
          {title}
        </Header>
      )}
      {children}
    </AriaMenuSection>
  );
}

export function MenuSeparator() {
  return <Separator className="my-1 border-t-2" />;
}

export type MenuButtonProps = {
  label: string;
  value?: string;
  icon?: ComponentType<IconProps>;
  /** Shows only the icon; the label stays as the accessible name. */
  iconOnly?: boolean;
  /** `field` only: shows the value alone; the label stays in the name. */
  labelHidden?: boolean;
  /** The sheet's title on phones. Defaults to the label. */
  title?: string;
  selectionMode?: 'none' | 'single' | 'multiple';
  /** Controls whether the menu is open, for a shortcut that opens it. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  selectedKeys?: Selection;
  onSelectionChange?: (keys: Selection) => void;
  className?: string;
  /**
   * `field` (default): muted label, value and ▾ on `card`. `strip`: a pane of
   * a strip showing icon, value and ▾, with the label as its accessible name;
   * the value hides on phones. `icon`: the icon alone (`⋮`), with the label
   * as its accessible name. `row`: a full width settings row: muted label,
   * the value on the right and a faint ▾.
   */
  variant?: 'field' | 'strip' | 'icon' | 'row';
  /** Strip only: false leaves out the ▾ (the mockup's period and filter). */
  chevron?: boolean;
  /** Strip only: a filled count after the text, for example active filters. */
  badge?: string;
  /**
   * Which side the popover opens on; the command line opens upwards. Where it
   * sits sideways follows the trigger's place in the app.
   */
  side?: MenuSide;
  children: ReactNode;
};

/** A `label value ▾` control that opens a menu. */
export function MenuButton({
  label,
  value,
  icon: Icon,
  iconOnly = false,
  labelHidden = false,
  title,
  selectionMode = 'none',
  open: controlledOpen,
  onOpenChange,
  selectedKeys,
  onSelectionChange,
  className,
  variant = 'field',
  chevron = true,
  badge,
  side = 'bottom',
  children,
}: MenuButtonProps) {
  const presentation = menuPresentation(useFrameWidth());
  const [ownOpen, setOwnOpen] = useState(false);
  const open = controlledOpen ?? ownOpen;
  const setOpen = (next: boolean) => {
    setOwnOpen(next);
    onOpenChange?.(next);
  };

  const trigger = useRef<HTMLButtonElement>(null);
  const [placement, setPlacement] = useState(() => menuPlacement(side, 0, 0));
  // Measured as the menu opens, however it was opened, and before it is painted.
  useLayoutEffect(() => {
    const el = trigger.current;
    if (!open || el === null) return;
    // The app's frame, which a trigger in a sheet is not inside.
    const frame = (el.getRootNode() as ParentNode).querySelector('.frame');
    const centre = (rect: DOMRect) => rect.left + rect.width / 2;
    setPlacement(
      menuPlacement(
        side,
        centre(el.getBoundingClientRect()),
        frame === null
          ? window.innerWidth / 2
          : centre(frame.getBoundingClientRect()),
      ),
    );
  }, [open, side]);

  const strip = variant === 'strip';
  const iconFace = variant === 'icon';
  const row = variant === 'row';
  // The strip face shows only the value, so the name carries both (the
  // visible text stays part of the name, WCAG 2.5.3).
  const stripName = [value === undefined ? label : `${label}: ${value}`, badge]
    .filter((part) => part !== undefined)
    .join(', ');
  const faceClass = strip
    ? stripButtonClass
    : iconFace
      ? cn(buttonClass('bare'), 'px-0 text-text')
      : row
        ? settingRowClass
        : menuButtonClass;
  const named = strip
    ? { 'aria-label': stripName }
    : iconFace
      ? { 'aria-label': label }
      : {};
  // The arrow points to where the menu opens.
  const Arrow = side === 'top' ? IconArrowUpSLine : IconArrowDownSLine;
  const face = iconFace ? (
    Icon === undefined ? null : (
      <Icon className="size-4" />
    )
  ) : row ? (
    <SettingRowFace label={label} value={value} />
  ) : strip ? (
    <>
      {Icon === undefined ? null : (
        <Icon className="size-4 shrink-0 text-primary" />
      )}
      {/* With no value the label shows, as the filter's word does. */}
      <span className="min-w-0 truncate compact:hidden">{value ?? label}</span>
      {badge === undefined ? null : (
        <span className="bg-primary px-1 font-semibold text-on-primary">
          {badge}
        </span>
      )}
      {chevron ? <Arrow className="size-4 shrink-0 text-text-muted" /> : null}
    </>
  ) : (
    <>
      {Icon === undefined ? null : <Icon className="size-4 shrink-0" />}
      <span
        className={cn(
          // Short of room, the value stays and the label gives way.
          value !== undefined && 'min-w-0 shrink-9999 truncate text-text-muted',
          (iconOnly || labelHidden) && 'sr-only',
        )}
      >
        {label}
      </span>
      {value === undefined || iconOnly ? null : (
        <span className="min-w-0 truncate">{value}</span>
      )}
      {iconOnly ? null : (
        <Arrow className="ml-auto size-4 shrink-0 text-text-muted" />
      )}
    </>
  );
  const list = useRef<HTMLDivElement>(null);
  const menu = (
    <AriaMenu
      ref={list}
      aria-label={title ?? label}
      selectionMode={selectionMode}
      {...(selectedKeys === undefined ? {} : { selectedKeys })}
      {...(onSelectionChange === undefined && selectionMode !== 'single'
        ? {}
        : {
            onSelectionChange: (keys: Selection) => {
              onSelectionChange?.(keys);
              // A popover closes on a single choice by itself; a sheet does not.
              if (presentation === 'sheet' && selectionMode === 'single')
                setOpen(false);
            },
          })}
      {...(presentation === 'sheet' && selectionMode === 'none'
        ? {
            onAction: () => {
              setOpen(false);
            },
          }
        : {})}
      className={cn(
        'min-w-48 py-1 outline-none',
        // The menu scrolls itself, so the arrow keys bring an item into view.
        // The popover's own max-height is overridden by the position it computes.
        presentation === 'popover' && 'scroll max-h-80',
      )}
    >
      {children}
    </AriaMenu>
  );

  if (presentation === 'sheet') {
    return (
      <>
        <Button
          onPress={() => {
            setOpen(true);
          }}
          aria-haspopup="menu"
          aria-expanded={open}
          {...named}
          className={cn(faceClass, className)}
        >
          {face}
        </Button>
        <Sheet
          isOpen={open}
          onOpenChange={setOpen}
          title={title ?? label}
          named={title !== undefined}
        >
          {menu}
        </Sheet>
      </>
    );
  }
  return (
    <MenuTrigger isOpen={open} onOpenChange={setOpen}>
      <Button ref={trigger} {...named} className={cn(faceClass, className)}>
        {face}
      </Button>
      <Popover placement={placement} className={popoverClass}>
        {menu}
        <ScrollCubes of={list} />
      </Popover>
    </MenuTrigger>
  );
}
