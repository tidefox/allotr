import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  useState,
  type ReactNode,
  type SyntheticEvent,
  useCallback,
} from 'react';
import { Button as AriaButton } from 'react-aria-components';
import type { UpdateLedgerSettingsBody } from '@allotr/shared';
import { Button, SettingRowFace, settingRowClass } from '@/components/buttons';
import { MenuButton, MenuRadioItem, MenuSection } from '@/components/menu';
import { Sheet } from '@/components/sheet';
import { budgetQueryKeys } from '@/lib/budgets';
import { ledgerSettingsQuery } from '@/lib/ledger';
import { describeProblem, errorMessage } from '@/lib/problem';
import {
  figureQueryKeys,
  invalidate,
  updateLedgerSettings,
} from '@/lib/settings';
import { cn } from '@/lib/utils';
import { t } from '@/messages/t';

// The pieces the settings tabs are built from (docs/ui.md §6). A tab is two
// panes side by side from 1000 px and one above the other below. A value row
// is itself the control: it opens a menu (choices) or a sheet (typed values).

/** The two panes of a settings tab. The second fills the height left. */
export function Panes({ children }: { children: [ReactNode, ReactNode] }) {
  return (
    <div className="grid min-h-full grid-cols-1 gap-1 wide:grid-cols-2 narrow:grid-rows-[auto_1fr]">
      {children}
    </div>
  );
}

/** A group of rows in a pane; a 2 px `chrome` line splits it from the last. */
export function RowGroup({ children }: { children: ReactNode }) {
  return (
    <div className="border-t-2 py-1 first:border-t-0 first:pt-0">
      {children}
    </div>
  );
}

/**
 * A setting whose control is always in view: the label, what it does in
 * muted text, and the control on the right, or below when there is no room.
 */
export function SettingRow({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-10 flex-wrap items-center justify-between gap-x-3 px-pad py-1 [--h-hit:calc(var(--u)*4)]">
      <div className={cn('min-w-0', hint !== undefined && 'flex-1 basis-60')}>
        <p>{label}</p>
        {hint === undefined ? null : (
          <p className="font-ui text-text-muted">{hint}</p>
        )}
      </div>
      <div className="ml-auto flex max-w-full items-center">{children}</div>
    </div>
  );
}

/** A message in a tile body: status, or an error with a retry. */
export function Notice({
  children,
  tone = 'muted',
  role,
}: {
  children: ReactNode;
  tone?: 'muted' | 'negative';
  role?: 'status' | 'alert';
}) {
  return (
    <p
      {...(role === undefined ? {} : { role })}
      className={cn(
        'px-pad py-2 font-ui',
        tone === 'negative' ? 'text-negative' : 'text-text-muted',
      )}
    >
      {children}
    </p>
  );
}

/** A request's failure in words, or nothing. */
export function FailureLine({ error }: { error: unknown }) {
  if (error === null || error === undefined) return null;
  return (
    <p role="alert" className="text-negative">
      {errorMessage(error)}
    </p>
  );
}

export type SettingChoice = Readonly<{ id: string; label: string }>;

/**
 * A row whose value is picked from a short list in an in-app menu. The
 * whole row is the control; the hint is the menu's first line.
 */
export function ChoiceRow({
  label,
  value,
  choices,
  hint,
  disabled = false,
  onChange,
}: {
  label: string;
  value: string;
  choices: readonly SettingChoice[];
  hint?: string | undefined;
  disabled?: boolean;
  onChange: (id: string) => void;
}) {
  const chosen = choices.find((c) => c.id === value);
  const items = choices.map((choice) => (
    <MenuRadioItem key={choice.id} id={choice.id} label={choice.label} />
  ));
  return (
    <MenuButton
      variant="row"
      label={label}
      value={chosen?.label ?? value}
      selectionMode="single"
      selectedKeys={new Set([value])}
      onSelectionChange={(keys) => {
        const [first] = keys === 'all' ? [] : [...keys];
        if (first !== undefined && !disabled) onChange(String(first));
      }}
    >
      {hint === undefined ? (
        items
      ) : (
        <MenuSection title={hint} note>
          {items}
        </MenuSection>
      )}
    </MenuButton>
  );
}

/**
 * A row whose value is typed in a sheet. The whole row opens the sheet,
 * which carries the explanation.
 */
export function FormRow({
  label,
  value,
  onOpen,
}: {
  label: string;
  value: string;
  onOpen: () => void;
}) {
  return (
    <AriaButton
      aria-haspopup="dialog"
      onPress={onOpen}
      className={settingRowClass}
    >
      <SettingRowFace label={label} value={value} />
    </AriaButton>
  );
}

/** A muted explanation under the rows of a tile. */
export function Note({
  children,
  tone = 'muted',
}: {
  children: ReactNode;
  tone?: 'muted' | 'warning';
}) {
  return (
    <p
      className={cn(
        'px-pad py-2 font-ui',
        tone === 'warning' ? 'text-text' : 'text-text-muted',
      )}
    >
      {children}
    </p>
  );
}

/** A save that failed, announced next to the rows it came from. */
export function SaveError({ error }: { error: unknown }) {
  if (error === null || error === undefined) return null;
  return (
    <p role="alert" className="px-pad py-2 text-negative">
      {describeProblem(error).message}
    </p>
  );
}

/** A tile body for a failed read, with a retry. */
export function Failed({ retry }: { retry: () => void }) {
  return (
    <div role="alert" className="flex items-center gap-2 px-pad py-2">
      <span className="text-negative">
        {t('settingsMoney.common.loadFailed')}
      </span>
      <Button onPress={retry}>{t('settingsMoney.common.retry')}</Button>
    </div>
  );
}

/**
 * Saves part of the ledger settings. The reply replaces the cached
 * settings, and every figure that depends on them is refetched.
 */
export function useSaveSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateLedgerSettingsBody) => updateLedgerSettings(body),
    onSuccess: (next) => {
      queryClient.setQueryData(ledgerSettingsQuery.queryKey, next);
      void invalidate(queryClient, [...figureQueryKeys, ...budgetQueryKeys]);
    },
  });
}

/**
 * A sheet around one small form: a title, the fields, the error, and
 * cancel / save. `onSubmit` runs when the form is sent.
 */
export function EditSheet({
  title,
  onClose,
  onSubmit,
  pending = false,
  error,
  submitLabel = t('settingsMoney.common.save'),
  extra,
  children,
}: {
  title: string;
  onClose: () => void;
  onSubmit: () => void;
  pending?: boolean;
  error?: unknown;
  submitLabel?: string;
  /** Another action beside save, for example a clear. */
  extra?: ReactNode;
  children: ReactNode;
}) {
  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    onSubmit();
  };
  return (
    <Sheet
      isOpen
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={title}
      closeLabel={t('settingsMoney.common.close')}
    >
      <form
        onSubmit={submit}
        noValidate
        className="flex flex-col gap-3 px-pad py-3"
      >
        {children}
        {error === undefined || error === null ? null : (
          <p role="alert" className="text-negative">
            {describeProblem(error).message}
          </p>
        )}
        <div className="flex items-center justify-end gap-2">
          {extra}
          <Button onPress={onClose}>{t('settingsMoney.common.cancel')}</Button>
          <Button kind="primary" type="submit" isDisabled={pending}>
            {pending ? t('settingsMoney.common.saving') : submitLabel}
          </Button>
        </div>
      </form>
    </Sheet>
  );
}

/** Sheet state for a form that saves part of the settings, then closes. */
export function useSheet<T = true>() {
  const [open, setOpen] = useState<T | null>(null);
  // The same two functions on every draw, so that a memoised row stays.
  const show = useCallback((value: T) => {
    setOpen(value);
  }, []);
  const close = useCallback(() => {
    setOpen(null);
  }, []);
  return [open, show, close] as const;
}
