import { use, type ComponentType, type ReactNode } from 'react';
import {
  Button as AriaButton,
  SelectionIndicator,
  ToggleButton,
  ToggleButtonGroup,
  type ButtonProps as AriaButtonProps,
} from 'react-aria-components';
import type { IconProps } from '@/generated/icons';
import { IconArrowDownSLine, IconCloseLine } from '@/generated/icons';
import { cn } from '@/lib/utils';
import { ButtonKindContext, type ButtonKind } from './button-kind.ts';

// Controls (docs/ui.md §4). They sit on `card` and step up to `card-raised`
// under the pointer. Focus ring and cursor come from the base layer. Every
// control is at least one line tall (`h-hit`), and taller on a phone.

/** The accent fill of the main action, also for one that is not a `Button`. */
export const accentClass =
  'bg-primary font-semibold text-on-primary hover:bg-primary-hover hover:brightness-110 pressed:brightness-90';

const kinds: Record<ButtonKind, string> = {
  plain: 'bg-card hover:bg-card-raised pressed:bg-card-raised',
  primary: accentClass,
  danger: 'bg-card text-negative hover:bg-card-raised pressed:bg-card-raised',
  bare: 'text-primary hover:bg-card pressed:bg-card-raised',
};

/** The face of a `Button`, for a link that looks like one. */
export function buttonClass(kind: ButtonKind = 'plain'): string {
  return cn(
    'keycap inline-flex h-hit min-w-hit shrink-0 items-center justify-center gap-2 px-2 align-top whitespace-nowrap',
    kinds[kind],
  );
}

/**
 * A button in a list row. Its fill stops short of the row's edges, so the
 * buttons of neighbouring rows do not read as one strip; the whole height
 * still takes the press.
 */
export const inRowClass = 'border-y-2 border-transparent bg-clip-padding';

/** `[k]`: the key that does the same as a control; hidden with key hints off. */
export function KeyHint({ children }: { children: string }) {
  return (
    <kbd aria-hidden="true" className="text-text-muted narrow:hidden">
      [{children}]
    </kbd>
  );
}

/** A button: `pay`, `edit [e]`, `save`. See `ButtonKind` for which to use. */
export function Button({
  icon: Icon,
  kind,
  hint,
  className,
  children,
  ...props
}: Omit<AriaButtonProps, 'children' | 'className'> & {
  icon?: ComponentType<IconProps>;
  /** `plain`, or `bare` in a title bar. */
  kind?: ButtonKind;
  /** The key that does the same, for example `e`. */
  hint?: string;
  className?: string;
  /** Left out for an icon-only button, which needs an `aria-label`. */
  children?: ReactNode;
}) {
  const inherited = use(ButtonKindContext);
  return (
    <AriaButton
      {...props}
      className={cn(
        buttonClass(kind ?? inherited),
        'disabled:cursor-not-allowed disabled:bg-card disabled:text-text-muted disabled:brightness-100',
        className,
      )}
    >
      {Icon === undefined ? null : <Icon className="size-4 shrink-0" />}
      {children}
      {hint === undefined ? null : <KeyHint>{hint}</KeyHint>}
    </AriaButton>
  );
}

/**
 * A full-height pane of a strip (title strip, command line) that is a
 * control. The strip leaves half a cube between its panes.
 */
export const stripButtonClass =
  'press flex h-full min-w-10 shrink-0 items-center justify-center gap-2 bg-canvas px-3 whitespace-nowrap';

/** A choice: muted label, value, ▾ on `card`. The menu is in menu.tsx. */
export const menuButtonClass =
  'keycap inline-flex h-hit min-w-hit max-w-full items-center gap-2 bg-card px-2 align-top whitespace-nowrap hover:bg-card-raised';

/**
 * A settings row that is itself the control: label, value, ▾. Capped at a
 * readable width, so on a wide screen the value stays next to its label.
 */
export const settingRowClass =
  'press grid min-h-field w-full max-w-[calc(var(--u)*90)] grid-cols-[minmax(0,1fr)_auto_calc(var(--u)*2)] items-center gap-x-2 px-pad text-left';

/** The cells of a `settingRowClass` control. */
export function SettingRowFace({
  label,
  value,
  tag,
}: {
  label: string;
  value?: string | undefined;
  /** A small tag after the label, such as `planned`. */
  tag?: ReactNode;
}) {
  return (
    <>
      <span className="min-w-0 truncate text-text-muted">
        {label}
        {tag}
      </span>
      <span className="min-w-0 truncate font-ui">{value}</span>
      <IconArrowDownSLine
        aria-hidden="true"
        className="size-4 text-text-muted"
      />
    </>
  );
}

export type ToggleOption<Id extends string> = Readonly<{
  id: Id;
  label: string;
  icon?: ComponentType<IconProps>;
}>;

/**
 * A few choices side by side; the chosen one is filled `primary`. The fill
 * slides over from the choice before it, and the choice itself counts at once.
 */
export function ToggleGroup<Id extends string>({
  label,
  options,
  value,
  onChange,
  className,
}: {
  label: string;
  options: readonly ToggleOption<Id>[];
  value: Id;
  onChange: (id: Id) => void;
  className?: string;
}) {
  return (
    <ToggleButtonGroup
      aria-label={label}
      selectionMode="single"
      disallowEmptySelection
      selectedKeys={[value]}
      onSelectionChange={(keys) => {
        const [next] = [...keys];
        if (next !== undefined) onChange(next as Id);
      }}
      className={cn('inline-flex max-w-full flex-wrap', className)}
    >
      {options.map(({ id, label: text, icon: Icon }) => (
        <ToggleButton
          key={id}
          id={id}
          className={cn(
            'keycap relative isolate inline-flex h-hit min-w-hit items-center justify-center gap-2 bg-card px-3 hover:bg-card-raised',
            // Over its neighbours, so the fill is seen on its way from them.
            'selected:z-[1] selected:font-semibold selected:text-on-primary',
          )}
        >
          <SelectionIndicator className="absolute inset-0 -z-1 bg-primary transition-[translate,width,height] duration-(--dur-snap) ease-tui-snap" />
          {Icon === undefined ? null : <Icon className="size-4 shrink-0" />}
          <span className="truncate">{text}</span>
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  );
}

export type TagTone = 'muted' | 'warning' | 'negative' | 'positive';

const tagTone: Record<TagTone, string> = {
  muted: 'text-text-muted',
  // `warning` is fitted for marks, not text, so it colours a cube.
  warning: 'text-text',
  negative: 'text-negative',
  positive: 'text-positive',
};

/** A word about an item, in the colour of what it means: `3d`, `9d late`, `✓ paid`. */
export function Tag({
  tone = 'muted',
  className,
  children,
}: {
  tone?: TagTone;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap',
        tagTone[tone],
        className,
      )}
    >
      {tone === 'warning' ? (
        <span aria-hidden="true" className="size-2 shrink-0 bg-warning" />
      ) : null}
      {children}
    </span>
  );
}

/** A filter chip: a muted kind, the value and a remove (×) button. */
export function Chip({
  label,
  kind,
  removeLabel,
  onRemove,
}: {
  label: string;
  /** What the value is, for example `category`; shown muted before it. */
  kind?: string | undefined;
  /** Accessible name of the remove button, for example "Remove Food". */
  removeLabel: string;
  onRemove: () => void;
}) {
  return (
    <span className="inline-flex h-hit min-w-0 items-center gap-2 bg-card pl-2">
      {kind === undefined ? null : (
        <span className="shrink-0 text-text-muted">{kind}</span>
      )}
      <span className="truncate">{label}</span>
      <AriaButton
        aria-label={removeLabel}
        onPress={onRemove}
        className="flex size-hit shrink-0 items-center justify-center text-text-muted hover:bg-card-raised hover:text-text"
      >
        <IconCloseLine className="size-4" />
      </AriaButton>
    </span>
  );
}
