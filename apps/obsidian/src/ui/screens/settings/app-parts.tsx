import type { PaletteTheme, Role } from '@allotr/shared';
import type { ReactNode } from 'react';
import { CheckboxButton, CheckboxField } from 'react-aria-components';
import { IconCheckboxBlankLine, IconCheckboxLine } from '@/generated/icons';
import { cn } from '@/lib/utils';

// Small pieces the App tab and the theme editor share.

/** A label on the left, its control on the right; the text truncates first. */
export function PreferenceRow({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string | undefined;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-row flex-wrap items-center justify-between gap-x-3 px-pad py-1">
      <div className="min-w-0">
        <p className="truncate">{label}</p>
        {hint === undefined ? null : (
          <p className="truncate font-ui text-text-muted">{hint}</p>
        )}
      </div>
      <div className="max-w-full shrink-0">{children}</div>
    </div>
  );
}

/** One colour as a flat square. The colour is a theme's own, set inline. */
export function Swatch({
  color,
  className,
}: {
  color: string;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn('block size-4 shrink-0 border border-outline', className)}
      style={{ backgroundColor: color }}
    />
  );
}

/** A checkbox as ☑ and a short word. */
export function CheckControl({
  label,
  text,
  checked,
  onChange,
}: {
  /** The accessible name. */
  label: string;
  text: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const Icon = checked ? IconCheckboxLine : IconCheckboxBlankLine;
  return (
    <CheckboxField
      aria-label={label}
      isSelected={checked}
      onChange={onChange}
      className="inline-flex"
    >
      <CheckboxButton className="press inline-flex min-h-hit items-center gap-1.5 whitespace-nowrap text-text-muted">
        <Icon aria-hidden="true" className="size-4 text-primary" />
        {text}
      </CheckboxButton>
    </CheckboxField>
  );
}

/**
 * A theme's key roles as a row of cubes on the theme's own canvas, so it
 * shows how the colours stand out there.
 */
export function Swatches({
  theme,
  roles,
}: {
  theme: PaletteTheme;
  roles: readonly Role[];
}) {
  const colours = theme.resolved.roles;
  return (
    <span
      aria-hidden="true"
      className="flex shrink-0 p-1"
      style={{ backgroundColor: colours.canvas }}
    >
      <span className="cubes flex">
        {roles.map((role) => (
          <span
            key={role}
            className="size-2"
            style={{ backgroundColor: colours[role] }}
          />
        ))}
      </span>
    </span>
  );
}
