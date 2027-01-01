import { useMemo, type Dispatch, type SetStateAction } from 'react';
import type { AccountView, CategoryView } from '@allotr/shared';
import { Button, ToggleGroup } from '@/components/buttons';
import {
  addLine,
  amountExample,
  draftErrorText,
  endSplit,
  isSplit,
  lineField,
  removeLine,
  splitCurrency,
  splitRemainder,
  startSplit,
  updateLine,
  type DraftErrors,
  type DraftField,
  type QuickEntryDraft,
} from '@/features/quick-entry/draft';
import { spreadsByDefault } from '@/features/quick-entry/spread';
import { IconCloseLine } from '@/generated/icons';
import { formatMoney } from '@/lib/format-money';
import { cn } from '@/lib/utils';
import { t } from '@/messages/t';
import { accountChoicesFor, categoryChoicesFor } from './choices.ts';
import { ChoiceField, FormRow, lineClass, TextField } from './fields.tsx';
import { PayeeField } from './payee-field.tsx';

/**
 * The fields of an entry being edited: amount, accounts, category or split
 * lines, note, date and time. The caller owns the draft, the errors and the
 * buttons. New entries are logged in the log panel.
 */
export function EntryFields({
  draft,
  setDraft,
  errors,
  accounts,
  categories,
  locale,
  autoFocus = true,
  withPeople = false,
}: {
  draft: QuickEntryDraft;
  setDraft: Dispatch<SetStateAction<QuickEntryDraft>>;
  errors: DraftErrors;
  accounts: readonly AccountView[];
  categories: readonly CategoryView[];
  locale: string;
  autoFocus?: boolean;
  /**
   * The form also takes people the bill is split with: one category for the
   * whole expense, and no time (the split is dated by day).
   */
  withPeople?: boolean;
}) {
  const context = useMemo(() => ({ accounts, locale }), [accounts, locale]);
  const patch = (next: Partial<QuickEntryDraft>) => {
    setDraft((d) => ({ ...d, ...next }));
  };
  const account = accounts.find((a) => a.id === draft.accountId);
  const toAccount = accounts.find((a) => a.id === draft.toAccountId);
  const example = (currency: string | undefined) =>
    amountExample(currency ?? 'USD', locale);
  const errorText = (field: DraftField, currency?: string) => {
    const key = errors[field];
    return key === undefined
      ? undefined
      : draftErrorText(key, example(currency));
  };
  const crossCurrency =
    draft.kind === 'transfer' &&
    account !== undefined &&
    toAccount !== undefined &&
    account.currency !== toAccount.currency;
  const accountChoices = accountChoicesFor(accounts, [
    draft.accountId,
    draft.toAccountId,
  ]);
  const categoryChoices = categoryChoicesFor(categories, draft.kind);
  const remainder = isSplit(draft) ? splitRemainder(draft, context) : null;
  const lineCurrency = splitCurrency(draft, accounts);

  const transfer = draft.kind === 'transfer';
  // A difference found when reconciling: no one was paid, and it has no
  // source of money until it is given a category.
  const adjusting =
    draft.adjustment === true && !isSplit(draft) && draft.categoryId === '';

  const accountField = (
    <ChoiceField
      label={transfer ? t('quickEntry.fromAccount') : t('quickEntry.account')}
      value={draft.accountId}
      choices={accountChoices}
      placeholder={t('transactionDetail.edit.chooseAccount')}
      onChange={(accountId) => {
        patch({ accountId });
      }}
      error={errorText('accountId')}
    />
  );

  return (
    <>
      <TextField
        label={t('quickEntry.amountIn', { currency: account?.currency ?? '' })}
        value={draft.amount}
        onChange={(amount) => {
          patch({ amount });
        }}
        error={errorText('amount', account?.currency)}
        inputMode="decimal"
        autoFocus={autoFocus}
        inputClassName="h-10 text-big"
      />
      {draft.foreignCurrency === '' ? null : (
        <TextField
          label={t('quickEntry.priceIn', { currency: draft.foreignCurrency })}
          value={draft.foreign}
          onChange={(foreign) => {
            patch({ foreign });
          }}
          error={errorText('foreign', draft.foreignCurrency)}
          inputMode="decimal"
        />
      )}
      <TextField
        label={t('transactionDetail.edit.note')}
        value={draft.note}
        onChange={(note) => {
          patch({ note });
        }}
      />
      {transfer || withPeople || adjusting ? null : (
        <PayeeField
          kind={draft.kind === 'income' ? 'income' : 'expense'}
          value={draft.payee}
          onChange={(payee) => {
            patch({ payee });
          }}
          error={errorText('payee')}
        />
      )}
      {transfer ? accountField : null}
      {transfer ? (
        <ChoiceField
          label={t('quickEntry.toAccount')}
          value={draft.toAccountId}
          choices={accountChoices}
          placeholder={t('transactionDetail.edit.chooseAccount')}
          onChange={(toAccountId) => {
            patch({ toAccountId });
          }}
          error={errorText('toAccountId')}
        />
      ) : null}
      {crossCurrency ? (
        <TextField
          label={t('quickEntry.receivedIn', { currency: toAccount.currency })}
          value={draft.received}
          onChange={(received) => {
            patch({ received });
          }}
          error={errorText('received', toAccount.currency)}
          inputMode="decimal"
        />
      ) : null}

      {isSplit(draft) ? (
        <fieldset className="flex flex-col gap-1">
          <legend className="pb-1 text-text-muted">
            {t('quickEntry.split.legend')}
          </legend>
          {draft.lines.map((line, index) => (
            <div key={index} className={lineClass}>
              <ChoiceField
                label={t('quickEntry.split.category', { n: index + 1 })}
                labelHidden
                value={line.categoryId}
                choices={categoryChoices}
                placeholder={t('quickEntry.chooseCategory')}
                onChange={(categoryId) => {
                  setDraft((d) => updateLine(d, index, { categoryId }));
                }}
                error={errorText(lineField(index, 'categoryId'))}
              />
              <TextField
                label={t('quickEntry.split.amount', { n: index + 1 })}
                labelHidden
                value={line.amount}
                onChange={(amount) => {
                  setDraft((d) => updateLine(d, index, { amount }));
                }}
                error={errorText(lineField(index, 'amount'), lineCurrency)}
                inputMode="decimal"
                inputClassName="text-right"
              />
              {draft.lines.length > 2 ? (
                <Button
                  icon={IconCloseLine}
                  aria-label={t('quickEntry.split.remove', { n: index + 1 })}
                  className="size-field"
                  onPress={() => {
                    setDraft((d) => removeLine(d, index));
                  }}
                />
              ) : null}
            </div>
          ))}
          <div className="flex flex-wrap items-center gap-1">
            <Button
              onPress={() => {
                setDraft(addLine);
              }}
            >
              {t('quickEntry.split.add')}
            </Button>
            <Button
              onPress={() => {
                setDraft(endSplit);
              }}
            >
              {t('quickEntry.split.end')}
            </Button>
            <p
              role="status"
              className={cn(
                'ml-auto',
                errors.lines === undefined
                  ? 'text-text-muted'
                  : 'text-negative',
              )}
            >
              {errors.lines === undefined
                ? remainderText(remainder, locale)
                : draftErrorText(errors.lines, example(lineCurrency))}
            </p>
          </div>
        </fieldset>
      ) : (
        <ChoiceField
          label={
            transfer
              ? t('quickEntry.categoryOptional')
              : t('quickEntry.category')
          }
          value={draft.categoryId}
          choices={categoryChoices}
          placeholder={
            transfer
              ? t('quickEntry.noCategory')
              : draft.adjustment === true
                ? t('entries.adjustment')
                : t('quickEntry.chooseCategory')
          }
          onChange={(categoryId) => {
            patch({ categoryId });
          }}
          error={errorText('categoryId')}
        />
      )}
      {transfer ? null : accountField}

      <FormRow>
        <TextField
          label={t('quickEntry.date')}
          value={draft.occurredOn}
          onChange={(occurredOn) => {
            patch({ occurredOn });
          }}
          placeholder={t('transactionDetail.edit.format')}
          error={errorText('occurredOn')}
        />
        {withPeople ? null : (
          <TextField
            label={t('quickEntry.time')}
            value={draft.occurredTime}
            onChange={(occurredTime) => {
              patch({ occurredTime });
            }}
            placeholder={t('transactionDetail.edit.timeFormat')}
            error={errorText('occurredTime')}
          />
        )}
      </FormRow>

      {transfer ? null : (
        <div className="flex flex-wrap items-center gap-1 empty:hidden">
          {isSplit(draft) || withPeople ? null : (
            <Button
              onPress={() => {
                setDraft(startSplit);
              }}
            >
              {t('quickEntry.split.start')}
            </Button>
          )}
          {draft.kind === 'expense' && !adjusting ? (
            <ToggleGroup
              label={t('quickEntry.funding.label')}
              value={draft.funding}
              options={[
                { id: 'own' as const, label: t('quickEntry.funding.own') },
                {
                  id: 'outside' as const,
                  label: t('quickEntry.funding.outside'),
                },
              ]}
              onChange={(funding) => {
                patch({ funding });
              }}
            />
          ) : null}
        </div>
      )}
      {draft.kind === 'expense' &&
      !adjusting &&
      !withPeople &&
      !isSplit(draft) &&
      draft.funding === 'own' ? (
        <div className="flex flex-col items-start gap-1">
          <ToggleGroup
            label={t('quickEntry.spread.label')}
            value={
              (draft.spread ?? spreadsByDefault(categories, draft.categoryId))
                ? 'spread'
                : 'today'
            }
            options={[
              { id: 'today' as const, label: t('quickEntry.spread.today') },
              { id: 'spread' as const, label: t('quickEntry.spread.spread') },
            ]}
            onChange={(value) => {
              const spread = value === 'spread';
              patch({
                // Back to what the category says, it follows it again.
                spread:
                  spread === spreadsByDefault(categories, draft.categoryId)
                    ? null
                    : spread,
              });
            }}
          />
          <p className="font-ui text-text-muted">
            {t('quickEntry.spread.hint')}
          </p>
        </div>
      ) : null}
      {draft.funding === 'outside' && draft.kind === 'expense' && !adjusting ? (
        <p className="-mt-1 font-ui text-text-muted">
          {t('quickEntry.funding.outsideHint')}
        </p>
      ) : null}
    </>
  );
}

function remainderText(
  remainder: ReturnType<typeof splitRemainder>,
  locale: string,
): string {
  if (remainder === null) return t('quickEntry.split.enterAmount');
  if (remainder.amountMinor === 0) return t('quickEntry.split.assigned');
  const amount = formatMoney(
    {
      ...remainder,
      amountMinor: Math.abs(remainder.amountMinor),
    },
    'symbol',
    locale,
  );
  return remainder.amountMinor > 0
    ? t('quickEntry.split.left', { amount })
    : t('quickEntry.split.over', { amount });
}
