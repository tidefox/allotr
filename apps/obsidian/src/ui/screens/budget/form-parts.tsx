import { useId, useRef, type ReactNode, type SyntheticEvent } from 'react';
import type { LocalDate } from '@allotr/shared';
import { Button, ToggleGroup, type ToggleOption } from '@/components/buttons';
import { ChoiceField, TextField } from '@/components/form-fields';
import { FormMessage } from '@/components/form-message';
import { IconArrowDownSLine, IconArrowRightSLine } from '@/generated/icons';
import { formatTerminalDate } from '@/features/today/format';
import { cn } from '@/lib/utils';
import { t } from '@/messages/t';
import { ON_A_DATE, presetOf, type DatePreset } from './date-presets.ts';

// What the Budget sheets are made of (docs/ui.md §6): the two or three
// fields that matter, the rest behind `more`, and one row of actions.

const locale = 'en';

/**
 * A sheet's form: its fields, a failure in words and the actions. When a
 * submit leaves a field in error, that field gets the focus.
 */
export function SheetForm({
  label,
  error,
  pending = false,
  disabled = false,
  submitLabel,
  pendingLabel = t('budgetForms.saving'),
  closeText = t('budgetForms.cancel'),
  aside,
  onSubmit,
  onClose,
  children,
}: {
  /** The form's accessible name, when the sheet's title is not enough. */
  label?: string;
  /** What went wrong with the whole form. */
  error?: string | null;
  pending?: boolean;
  disabled?: boolean;
  submitLabel: string;
  pendingLabel?: string;
  /** What leaving says, `Cancel` by default. */
  closeText?: string;
  /** A rare action at the left of the row, such as delete. */
  aside?: ReactNode;
  onSubmit: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const form = useRef<HTMLFormElement>(null);
  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    if (pending || disabled) return;
    onSubmit();
    // After React has drawn the errors.
    requestAnimationFrame(() => {
      form.current
        ?.querySelector<HTMLElement>('input[aria-invalid=true]')
        ?.focus();
    });
  };
  return (
    <form
      ref={form}
      noValidate
      onSubmit={submit}
      {...(label === undefined ? {} : { 'aria-label': label })}
      className="flex flex-col gap-4 px-pad py-4"
    >
      {children}
      <FormMessage message={error ?? null} />
      <div className="flex items-center gap-2">
        {aside}
        <span className="flex-1" />
        <Button onPress={onClose}>{closeText}</Button>
        <Button kind="primary" type="submit" isDisabled={pending || disabled}>
          {pending ? pendingLabel : submitLabel}
        </Button>
      </div>
    </form>
  );
}

/** A sheet's body while what it needs loads, or when it cannot be read. */
export function SheetStatus({
  failed = false,
  children,
}: {
  failed?: boolean;
  children: ReactNode;
}) {
  return (
    <p
      role={failed ? 'alert' : 'status'}
      className={cn(
        'px-pad py-4 font-ui',
        failed ? 'text-negative' : 'text-text-muted',
      )}
    >
      {children}
    </p>
  );
}

/** Two fields side by side, their boxes level even when one has an error. */
export function FieldPair({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-2 items-start gap-2">{children}</div>;
}

/** A choice beside a text field: down a line, level with the field's well. */
export function BesideField({ children }: { children: ReactNode }) {
  return <div className="min-w-0 pt-6">{children}</div>;
}

/**
 * The fields few people change, folded behind one line that says what they
 * are set to: `▸ more  Everyday · no category`.
 */
export function More({
  summary,
  open,
  onToggle,
  children,
}: {
  /** The values inside, so nothing is decided unseen. */
  summary: readonly string[];
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const id = useId();
  const Arrow = open ? IconArrowDownSLine : IconArrowRightSLine;
  return (
    <div className="flex flex-col gap-4">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={onToggle}
        className="press -mx-pad flex min-h-hit items-center gap-2 px-pad"
      >
        <Arrow aria-hidden="true" className="size-4 shrink-0 text-text-muted" />
        <span className="shrink-0">{t('budgetForms.more')}</span>
        <span className="min-w-0 truncate font-ui text-text-muted">
          {open ? '' : summary.filter((part) => part !== '').join(' · ')}
        </span>
      </button>
      <div id={id} hidden={!open} className={open ? 'contents' : undefined}>
        {children}
      </div>
    </div>
  );
}

/** Two or three choices side by side, with what the chosen one does. */
export function SegmentField<Id extends string>({
  label,
  value,
  options,
  hint,
  onChange,
}: {
  label: string;
  value: Id;
  options: readonly ToggleOption<Id>[];
  /** One line about the chosen option. */
  hint?: string | undefined;
  onChange: (id: Id) => void;
}) {
  return (
    <div className="flex flex-col">
      <span aria-hidden="true" className="text-text-muted">
        {label}
      </span>
      <ToggleGroup
        label={label}
        value={value}
        options={options}
        onChange={onChange}
      />
      {hint === undefined ? null : (
        <p className="pt-1 font-ui text-text-muted">{hint}</p>
      )}
    </div>
  );
}

/**
 * A date as a menu of the usual answers, each with the day it means. The
 * last one, `on a date…`, opens a field to type any other.
 */
export function DateChoice({
  label,
  value,
  presets,
  typing,
  error,
  onChange,
}: {
  label: string;
  /** YYYY-MM-DD, or empty for no date. */
  value: string;
  presets: readonly DatePreset[];
  /** The user picked `on a date…`, whatever the text says. */
  typing: boolean;
  error?: string | undefined;
  onChange: (value: string, typing: boolean) => void;
}) {
  const chosen = typing ? ON_A_DATE : presetOf(presets, value);
  const day = (date: LocalDate | null) =>
    date === null ? '' : ` · ${formatTerminalDate(date, locale)}`;
  return (
    <>
      <ChoiceField
        label={label}
        value={chosen}
        placeholder=""
        choices={[
          ...presets.map((p) => ({
            id: p.id,
            label: `${p.label}${day(p.date)}`,
          })),
          { id: ON_A_DATE, label: t('budgetForms.onADate') },
        ]}
        onChange={(id) => {
          const preset = presets.find((p) => p.id === id);
          if (preset === undefined) onChange(value, true);
          else onChange(preset.date ?? '', false);
        }}
      />
      {chosen === ON_A_DATE ? (
        <TextField
          label={t('budgetForms.typedDate', { label })}
          value={value}
          placeholder={t('budgetForms.datePlaceholder')}
          error={error}
          autoFocus={typing}
          onChange={(next) => {
            onChange(next, true);
          }}
        />
      ) : null}
    </>
  );
}
