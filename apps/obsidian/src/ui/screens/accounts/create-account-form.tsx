import { type AccountView, type LedgerSettingsView } from '@allotr/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type SyntheticEvent } from 'react';
import { Button } from '@/components/buttons';
import {
  ACCOUNT_FIELD_ORDER,
  newAccountDraft,
  toCreateBody,
  type AccountDraft,
  type AccountDraftErrors,
} from '@/features/accounts/create-draft';
import { amountExample } from '@/features/quick-entry/draft';
import { ApiError } from '@/lib/api';
import { reformatAmountInput } from '@/lib/amount-input';
import { useCurrencyOptions } from '@/lib/currency-options';
import { createAccount, entryQueryKeys } from '@/lib/ledger';
import { describeProblem } from '@/lib/problem';
import { t } from '@/messages/t';
import { FormMessage } from '@/components/form-message';
import {
  ChoiceField,
  FormActions,
  TextField,
} from '../transactions/detail/fields.tsx';

// The new-account form, shared by setup and the Accounts screen (FR-L2).
// The currency is fixed once the account exists; the server validates
// everything again.

export function CreateAccountForm({
  group,
  settings,
  today,
  autoFocus = false,
  onCreated,
  onBusyChange,
}: {
  /** Fixes the budget group and hides its choice. */
  group?: AccountView['budgetGroup'];
  autoFocus?: boolean;
  settings: LedgerSettingsView;
  today: string;
  onCreated: (account: AccountView) => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<AccountDraft>(() => ({
    ...newAccountDraft(settings.defaultCurrency, today),
    ...(group === undefined ? {} : { budgetGroup: group }),
  }));
  const [errors, setErrors] = useState<AccountDraftErrors>({});
  const [nameTaken, setNameTaken] = useState(false);
  const currencies = useCurrencyOptions(settings.locale);
  const create = useMutation({
    mutationFn: createAccount,
    // The opening balance is an entry: every view that shows money changes.
    onSuccess: async () => {
      await Promise.all(
        entryQueryKeys.map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      );
    },
  });

  const credit = draft.kind === 'liability';

  const update = (patch: Partial<AccountDraft>) => {
    if (create.isError) create.reset();
    if (patch.name !== undefined) setNameTaken(false);
    setDraft((current) => ({ ...current, ...patch }));
  };
  const errorText = (field: (typeof ACCOUNT_FIELD_ORDER)[number]) => {
    if (field === 'name' && nameTaken)
      return t('accounts.create.errors.nameTaken');
    const key = errors[field];
    if (key === undefined) return undefined;
    return key === 'accounts.create.errors.balanceInvalid' ||
      key === 'accounts.create.errors.limitInvalid' ||
      key === 'accounts.create.errors.paymentInvalid'
      ? t(key, { example: amountExample(draft.currency, settings.locale) })
      : t(key);
  };

  function submit(event: SyntheticEvent) {
    event.preventDefault();
    if (create.isPending) return;
    const result = toCreateBody(draft, settings.locale);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    onBusyChange(true);
    create.mutate(result.body, {
      onSuccess: (account) => {
        onBusyChange(false);
        // A fresh form for the next account.
        setDraft({
          ...newAccountDraft(settings.defaultCurrency, today),
          budgetGroup: group ?? 'on',
        });
        onCreated(account);
      },
      onError: (error) => {
        onBusyChange(false);
        if (
          error instanceof ApiError &&
          error.problem.code === 'account_name_taken'
        ) {
          create.reset();
          setNameTaken(true);
        }
      },
    });
  }

  return (
    <form className="flex max-w-lg flex-col gap-3" onSubmit={submit} noValidate>
      <TextField
        label={t('accounts.create.name')}
        value={draft.name}
        onChange={(name) => {
          update({ name });
        }}
        error={errorText('name')}
        autoFocus={autoFocus}
      />
      <ChoiceField
        label={t('accounts.create.kind')}
        value={draft.kind}
        choices={(['asset', 'liability'] as const).map((id) => ({
          id,
          label: t(`accounts.create.kinds.${id}`),
        }))}
        placeholder={t('accounts.create.kinds.asset')}
        onChange={(kind) => {
          update({ kind: kind === 'liability' ? 'liability' : 'asset' });
        }}
      />
      <ChoiceField
        label={t('accounts.create.currency')}
        value={draft.currency}
        choices={currencies.map((o) => ({ id: o.code, label: o.label }))}
        placeholder={draft.currency}
        onChange={(currency) => {
          update({ currency });
        }}
        error={errorText('currency')}
      />
      <div
        onBlur={() => {
          update({
            openingBalance: reformatAmountInput(
              draft.openingBalance,
              draft.currency,
              settings.locale,
            ),
          });
        }}
      >
        <TextField
          label={t('accounts.create.balance', { currency: draft.currency })}
          value={draft.openingBalance}
          inputMode="decimal"
          onChange={(openingBalance) => {
            update({ openingBalance });
          }}
          error={errorText('openingBalance')}
        />
      </div>
      <p className="-mt-2 font-ui text-text-muted">
        {credit
          ? t('accounts.create.creditBalanceHint', {
              example: `-${amountExample(draft.currency, settings.locale)}`,
            })
          : t('accounts.create.balanceHint')}
      </p>
      {group === undefined ? (
        <ChoiceField
          label={t('accounts.create.group')}
          value={draft.budgetGroup}
          choices={(['on', 'off'] as const).map((id) => ({
            id,
            label: t(`accountDetail.groups.${id}`),
          }))}
          placeholder={t('accountDetail.groups.on')}
          onChange={(budgetGroup) => {
            update({ budgetGroup: budgetGroup === 'off' ? 'off' : 'on' });
          }}
        />
      ) : null}
      {credit ? (
        <>
          <div
            onBlur={() => {
              update({
                creditLimit: reformatAmountInput(
                  draft.creditLimit,
                  draft.currency,
                  settings.locale,
                ),
              });
            }}
          >
            <TextField
              label={t('accounts.create.limit', { currency: draft.currency })}
              value={draft.creditLimit}
              inputMode="decimal"
              onChange={(creditLimit) => {
                update({ creditLimit });
              }}
              error={errorText('creditLimit')}
            />
          </div>
          <TextField
            label={t('accounts.create.dueDay')}
            value={draft.dueDay}
            inputMode="numeric"
            onChange={(dueDay) => {
              update({ dueDay });
            }}
            error={errorText('dueDay')}
          />
          <div
            onBlur={() => {
              update({
                minPayment: reformatAmountInput(
                  draft.minPayment,
                  draft.currency,
                  settings.locale,
                ),
              });
            }}
          >
            <TextField
              label={t('accounts.create.minPayment', {
                currency: draft.currency,
              })}
              value={draft.minPayment}
              inputMode="decimal"
              onChange={(minPayment) => {
                update({ minPayment });
              }}
              error={errorText('minPayment')}
            />
          </div>
          <p className="-mt-2 font-ui text-text-muted">
            {t('accounts.create.creditHint')}
          </p>
        </>
      ) : null}
      <TextField
        label={t('accounts.create.subtype')}
        value={draft.subtype}
        onChange={(subtype) => {
          update({ subtype });
        }}
        error={errorText('subtype')}
      />
      <FormMessage
        message={create.isError ? describeProblem(create.error).message : null}
      />
      <FormActions>
        <Button kind="primary" type="submit" isDisabled={create.isPending}>
          {create.isPending
            ? t('accounts.create.saving')
            : t('accounts.create.save')}
        </Button>
      </FormActions>
    </form>
  );
}
