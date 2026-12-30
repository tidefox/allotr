import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type {
  AccountView,
  CategoryView,
  CreateRecurringBody,
  LocalDate,
  RecurringView,
  TransactionView,
  UpdateRecurringBody,
} from '@allotr/shared';
import { Button } from '@/components/buttons';
import { ChoiceField, TextField } from '@/components/form-fields';
import { Sheet } from '@/components/sheet';
import { amountExample } from '@/features/quick-entry/draft';
import {
  accountsQuery,
  categoriesQuery,
  tagsQuery,
  todayQuery,
} from '@/lib/ledger';
import { errorMessage } from '@/lib/problem';
import {
  createRecurring,
  deleteRecurring,
  previewRecurringSchedule,
  reopenRecurring,
  updateRecurring,
} from '@/lib/settings';
import { t } from '@/messages/t';
import {
  accountChoicesFor,
  categoryChoicesFor,
} from '@/screens/transactions/detail/choices.ts';
import { PayeeField } from '@/screens/transactions/detail/payee-field.tsx';
import { TagChoices } from '@/shell/command/log-extras.tsx';
import { formatDateWithYear } from '@/features/settings/schedule-words';
import { toSchedule } from './bill-form-model.ts';
import { More, SegmentField, SheetForm, SheetStatus } from './form-parts.tsx';
import {
  autoRefusal,
  draftFromRepeated,
  newRecurringDraft,
  recurringDraftOf,
  recurringName,
  toRecurringBody,
  type RecurringDraft,
  type RecurringErrors,
} from './recurring-model.ts';
import { ScheduleFields } from './schedule-fields.tsx';

const locale = 'en';

/**
 * Adds a repeating income or transfer, or edits `item`. With `repeat`, the
 * form opens filled in from that entry.
 */
export function RecurringSheet({
  item,
  repeat,
  onClose,
}: {
  item?: RecurringView;
  repeat?: TransactionView;
  onClose: () => void;
}) {
  const accounts = useQuery(accountsQuery).data?.accounts;
  const categories = useQuery(categoriesQuery).data?.categories;
  const today = useQuery(todayQuery);
  const title =
    item === undefined
      ? t('recurring.newTitle')
      : t('recurring.editTitle', {
          name: recurringName(item, accounts ?? [], categories ?? []),
        });
  return (
    <Sheet
      isOpen
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={title}
      closeLabel={t('budgetForms.close')}
    >
      {accounts === undefined ||
      categories === undefined ||
      today.data === undefined ? (
        <SheetStatus>{t('budgetForms.loading')}</SheetStatus>
      ) : (
        <RecurringForm
          title={title}
          item={item}
          repeat={repeat}
          accounts={accounts}
          categories={categories}
          today={today.data.today}
          onClose={onClose}
        />
      )}
    </Sheet>
  );
}

function errorText(
  errors: RecurringErrors,
  field: keyof RecurringErrors,
  currency: string,
): string | undefined {
  switch (errors[field]) {
    case undefined:
      return undefined;
    case 'required':
      return t('settings.bills.errors.amountRequired');
    case 'account':
      return t('recurring.errors.account');
    case 'same':
      return t('recurring.errors.same');
    case 'category':
      return t('recurring.errors.category');
    case 'decimals':
      return t('settings.bills.errors.amountDecimals');
    case 'positive':
      return t('settings.bills.errors.amountPositive');
    case 'every':
      return t('billForm.errors.every');
    case 'date':
      return t('budgetForms.dateError');
    default:
      return t('settings.bills.errors.amountInvalid', {
        example: amountExample(currency, locale),
      });
  }
}

/** The whole template as a change: what the form left empty is removed. */
function changeOf(
  body: CreateRecurringBody,
  rescheduled: boolean,
): UpdateRecurringBody {
  const change = {
    amount: body.amount,
    mode: body.mode,
    note: body.note ?? null,
    tagIds: body.tagIds ?? [],
    // Only when changed: an untouched schedule stays as it is.
    ...(rescheduled ? { schedule: body.schedule } : {}),
  };
  return body.kind === 'income'
    ? {
        ...change,
        accountId: body.accountId,
        categoryId: body.categoryId,
        payee: body.payee ?? null,
      }
    : {
        ...change,
        fromAccountId: body.fromAccountId,
        toAccountId: body.toAccountId,
        received: body.received ?? null,
      };
}

function RecurringForm({
  title,
  item,
  repeat,
  accounts,
  categories,
  today,
  onClose,
}: {
  title: string;
  item: RecurringView | undefined;
  repeat: TransactionView | undefined;
  accounts: readonly AccountView[];
  categories: readonly CategoryView[];
  today: LocalDate;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const tags = useQuery(tagsQuery).data?.tags ?? [];
  const [first] = useState<RecurringDraft>(() =>
    item !== undefined
      ? recurringDraftOf(item, locale)
      : repeat !== undefined
        ? draftFromRepeated(repeat, accounts, today, locale)
        : newRecurringDraft(accounts, today),
  );
  const [draft, setDraft] = useState(first);
  const [errors, setErrors] = useState<RecurringErrors>({});
  const [more, setMore] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const patch = (next: Partial<RecurringDraft>) => {
    setDraft((d) => ({ ...d, ...next }));
    setErrors((now) =>
      Object.fromEntries(
        Object.entries(now).filter(([field]) => !(field in next)),
      ),
    );
  };
  const initial = toSchedule(first);
  const current = toSchedule(draft);
  const rescheduled =
    JSON.stringify(initial.ok ? initial.schedule : null) !==
    JSON.stringify(current.ok ? current.schedule : null);
  const transfer = draft.kind === 'transfer';
  const account = accounts.find((a) => a.id === draft.accountId);
  const into = accounts.find((a) => a.id === draft.toAccountId);
  const currency = account?.currency ?? '';
  const crossed =
    transfer && into !== undefined && into.currency !== account?.currency;
  const refusal = autoRefusal(draft, accounts, categories);
  // A choice the form no longer offers is not sent.
  const mode =
    refusal !== null && draft.mode === 'auto' ? 'remind' : draft.mode;
  const finish = () => {
    void queryClient.invalidateQueries({ queryKey: ['today'] });
    void queryClient.invalidateQueries({ queryKey: ['payees'] });
    onClose();
  };
  const save = useMutation({
    mutationFn: (body: CreateRecurringBody) =>
      item === undefined
        ? createRecurring(body)
        : updateRecurring(item.id, changeOf(body, rescheduled)),
    onSuccess: finish,
  });
  const remove = useMutation({
    mutationFn: () => deleteRecurring(item?.id ?? ''),
    onSuccess: finish,
  });

  if (item !== undefined && confirmDelete)
    return (
      <SheetForm
        onSubmit={() => {
          remove.mutate();
        }}
        onClose={() => {
          setConfirmDelete(false);
        }}
        closeText={t('billForm.keep')}
        pending={remove.isPending}
        pendingLabel={t('billForm.deleting')}
        error={remove.isError ? errorMessage(remove.error) : null}
        submitLabel={t('recurring.deleteAction')}
      >
        <p className="font-ui">
          {t('recurring.deleteTitle', {
            name: recurringName(item, accounts, categories),
          })}{' '}
          <span className="text-text-muted">{t('recurring.deleteBody')}</span>
        </p>
      </SheetForm>
    );

  const accountField = (
    label: string,
    value: string,
    field: 'accountId' | 'toAccountId',
  ) => (
    <ChoiceField
      label={label}
      value={value}
      choices={accountChoicesFor(accounts, [value])}
      placeholder={t('settings.bills.chooseAccount')}
      onChange={(id) => {
        patch({ [field]: id });
      }}
      error={errorText(errors, field, currency)}
    />
  );
  const amountField = (
    label: string,
    value: string,
    field: 'amount' | 'received',
    code: string,
  ) => (
    <TextField
      label={label}
      value={value}
      inputMode="decimal"
      onChange={(next) => {
        patch({ [field]: next });
      }}
      error={errorText(errors, field, code)}
    />
  );

  return (
    <SheetForm
      label={title}
      onSubmit={() => {
        const result = toRecurringBody({ ...draft, mode }, accounts, locale);
        if (!result.ok) {
          setErrors(result.errors);
          return;
        }
        setErrors({});
        save.mutate(result.body);
      }}
      onClose={onClose}
      pending={save.isPending}
      error={save.isError ? errorMessage(save.error) : null}
      submitLabel={
        item === undefined ? t('recurring.save') : t('recurring.saveEdit')
      }
      aside={
        item === undefined ? null : (
          <Button
            kind="danger"
            onPress={() => {
              setConfirmDelete(true);
            }}
          >
            {t('recurring.delete')}
          </Button>
        )
      }
    >
      {item === undefined && repeat === undefined ? (
        <SegmentField
          label={t('recurring.kind')}
          value={draft.kind}
          options={[
            { id: 'income', label: t('recurring.income') },
            { id: 'transfer', label: t('recurring.transfer') },
          ]}
          onChange={(kind) => {
            patch({ kind });
          }}
        />
      ) : null}
      {transfer
        ? accountField(t('recurring.from'), draft.accountId, 'accountId')
        : accountField(t('recurring.into'), draft.accountId, 'accountId')}
      {transfer
        ? accountField(t('recurring.to'), draft.toAccountId, 'toAccountId')
        : null}
      {amountField(
        t('recurring.amountIn', { currency }),
        draft.amount,
        'amount',
        currency,
      )}
      {crossed
        ? amountField(
            t('recurring.receivedIn', { currency: into.currency }),
            draft.received,
            'received',
            into.currency,
          )
        : null}
      {transfer ? null : (
        <ChoiceField
          label={t('recurring.category')}
          value={draft.categoryId}
          choices={categoryChoicesFor(categories, 'income')}
          placeholder={t('recurring.noCategory')}
          onChange={(categoryId) => {
            patch({ categoryId });
          }}
          error={errorText(errors, 'categoryId', currency)}
        />
      )}
      <ScheduleFields
        draft={draft}
        onChange={patch}
        today={today}
        saved={item}
        previewOf={['recurring', 'schedule-preview', item?.id ?? null]}
        preview={(schedule) =>
          previewRecurringSchedule({
            ...(item === undefined ? {} : { recurringId: item.id }),
            schedule,
          })
        }
        changed={item === undefined || rescheduled}
        everyError={errorText(errors, 'every', currency)}
        dateError={errorText(errors, 'first', currency)}
      />
      <SegmentField
        label={t('recurring.mode')}
        value={mode}
        options={(['remind', 'auto', 'off'] as const)
          .filter((id) => id !== 'auto' || refusal === null)
          .map((id) => ({ id, label: t(`recurring.modes.${id}`) }))}
        hint={[
          t(`recurring.modeHints.${mode}`),
          refusal === 'paycheck' ? t('recurring.noAutoPaycheck') : '',
          refusal === 'currencies' ? t('recurring.noAutoCurrencies') : '',
        ]
          .join(' ')
          .trim()}
        onChange={(next) => {
          patch({ mode: next });
        }}
      />
      <More
        open={more}
        onToggle={() => {
          setMore(!more);
        }}
        summary={[
          draft.note,
          transfer ? '' : draft.payee,
          ...tags
            .filter((tag) => draft.tagIds.includes(tag.id))
            .map((tag) => tag.name),
        ]}
      >
        <TextField
          label={t('recurring.note')}
          value={draft.note}
          onChange={(note) => {
            patch({ note });
          }}
        />
        {transfer ? null : (
          <PayeeField
            kind="income"
            value={draft.payee}
            onChange={(payee) => {
              patch({ payee });
            }}
          />
        )}
        <TagChoices
          tags={tags}
          value={draft.tagIds}
          onChange={(tagIds) => {
            patch({ tagIds });
          }}
        />
      </More>
      {item === undefined ? null : <HandledDates item={item} today={today} />}
    </SheetForm>
  );
}

/** The dates logged or skipped, newest first, each to be taken back. */
function HandledDates({
  item,
  today,
}: {
  item: RecurringView;
  today: LocalDate;
}) {
  const queryClient = useQueryClient();
  const [gone, setGone] = useState<readonly LocalDate[]>([]);
  const reopen = useMutation({
    mutationFn: (dueOn: LocalDate) => reopenRecurring(item.id, dueOn),
    onSuccess: (_, dueOn) => {
      setGone((list) => [...list, dueOn]);
      void queryClient.invalidateQueries({ queryKey: ['today'] });
    },
  });
  const handled = item.handled.filter((d) => !gone.includes(d.dueOn));
  if (handled.length === 0) return null;
  return (
    <section aria-label={t('recurring.dates')} className="flex flex-col">
      <span className="text-text-muted">{t('recurring.dates')}</span>
      <ul>
        {handled.map((date) => {
          const day = formatDateWithYear(date.dueOn, today);
          const skipped = date.outcome === 'skipped';
          return (
            <li key={date.dueOn} className="flex min-h-hit items-center gap-2">
              <span className="min-w-0 flex-1 truncate">{day}</span>
              <span className="text-text-muted">
                {skipped
                  ? t('recurring.skipped')
                  : date.auto
                    ? t('recurring.posted')
                    : t('recurring.logged')}
              </span>
              <Button
                aria-label={
                  skipped
                    ? t('recurring.unskipOf', { date: day })
                    : t('recurring.unlinkOf', { date: day })
                }
                isDisabled={reopen.isPending}
                onPress={() => {
                  reopen.mutate(date.dueOn);
                }}
              >
                {skipped ? t('recurring.unskip') : t('recurring.unlink')}
              </Button>
            </li>
          );
        })}
      </ul>
      {reopen.isError ? (
        <p role="alert" className="text-negative">
          {errorMessage(reopen.error)}
        </p>
      ) : null}
    </section>
  );
}
