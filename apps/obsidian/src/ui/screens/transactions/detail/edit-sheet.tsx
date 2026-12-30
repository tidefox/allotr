import { useQuery } from '@tanstack/react-query';
import { useMemo, useState, type SyntheticEvent } from 'react';
import type {
  AccountView,
  CategoryView,
  TransactionView,
} from '@allotr/shared';
import { Button } from '@/components/buttons';
import { Sheet } from '@/components/sheet';
import {
  isSplit,
  startSplit,
  toBody,
  type DraftErrorKey,
  type DraftField,
  type EntryKind,
  type QuickEntryDraft,
} from '@/features/quick-entry/draft';
import { draftFromEntry } from '@/features/ledger/edit-draft';
import { sidesOfDraft, unsettledBy } from '@/features/ledger/reconciled';
import { useSaveEntry } from '@/features/quick-entry/use-save-entry';
import { accountsQuery, categoriesQuery } from '@/lib/ledger';
import { errorMessage } from '@/lib/problem';
import { randomId } from '@/lib/random-id';
import { t } from '@/messages/t';
import { EntryFields } from './entry-fields.tsx';
import { FormActions, formClass } from './fields.tsx';
import { ReconciledNotice } from './reconciled-notice.tsx';

const locale = 'en';

/**
 * Edit, or split, one entry. It is the quick entry draft and request
 * builder on a sheet: an edit posts the old entry's reversal plus the new
 * one, and resolves to the new entry's ID.
 */
export function EditSheet({
  entry,
  split,
  onClose,
  onSaved,
}: {
  entry: TransactionView & { kind: EntryKind };
  /** Opens with the entry already split across categories. */
  split: boolean;
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  const accounts = useQuery(accountsQuery);
  const categories = useQuery(categoriesQuery);
  const loaded = accounts.data !== undefined && categories.data !== undefined;
  const title = split
    ? t('transactionDetail.edit.splitTitle')
    : t('transactionDetail.edit.title');
  return (
    <Sheet
      isOpen
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={title}
      closeLabel={t('quickEntry.close')}
    >
      {loaded ? (
        <EditForm
          entry={entry}
          split={split}
          accounts={accounts.data.accounts}
          categories={categories.data.categories}
          onClose={onClose}
          onSaved={onSaved}
        />
      ) : (
        <p className="px-pad py-4 text-text-muted">{t('quickEntry.loading')}</p>
      )}
    </Sheet>
  );
}

function EditForm({
  entry,
  split,
  accounts,
  categories,
  onClose,
  onSaved,
}: {
  entry: TransactionView & { kind: EntryKind };
  split: boolean;
  accounts: readonly AccountView[];
  categories: readonly CategoryView[];
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  const [draft, setDraft] = useState<QuickEntryDraft>(() => {
    const base = draftFromEntry(entry, locale);
    return split && !isSplit(base) && base.kind !== 'transfer'
      ? startSplit(base)
      : base;
  });
  const [errors, setErrors] = useState<
    Partial<Record<DraftField, DraftErrorKey>>
  >({});
  const save = useSaveEntry(entry.id);
  const context = useMemo(() => ({ accounts, locale }), [accounts]);
  // Changing a balance adjustment takes its reconciliation back by itself.
  const unsettled =
    entry.adjustment === true
      ? []
      : unsettledBy(
          accounts,
          sidesOfDraft(draftFromEntry(entry, locale)),
          sidesOfDraft(draft),
        );
  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    const result = toBody(draft, context);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    // Left out, the server keeps the payee; a cleared field removes it.
    const cleared =
      entry.payee !== null &&
      result.body.kind !== 'transfer' &&
      result.body.payee === undefined;
    save.mutate(
      {
        body: cleared ? { ...result.body, payee: null } : result.body,
        idempotencyKey: randomId(),
      },
      { onSuccess: onSaved },
    );
  };

  return (
    <form onSubmit={submit} noValidate className={formClass}>
      <EntryFields
        draft={draft}
        setDraft={setDraft}
        errors={errors}
        accounts={accounts}
        categories={categories}
        locale={locale}
      />
      <ReconciledNotice accounts={unsettled} />
      {save.isError ? (
        <p role="alert" className="text-negative">
          {/* The server says why an adjustment could not stay one. */}
          {entry.adjustment === true
            ? errorMessage(save.error)
            : t('transactionDetail.actionFailed')}
        </p>
      ) : null}
      <FormActions>
        <Button onPress={onClose}>{t('transactionDetail.edit.cancel')}</Button>
        <Button kind="primary" type="submit" isDisabled={save.isPending}>
          {save.isPending
            ? t('quickEntry.saving')
            : t('quickEntry.saveChanges')}
        </Button>
      </FormActions>
    </form>
  );
}
