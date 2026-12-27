import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  formatMoneyInput,
  type AccountView,
  type BillView,
  type CategoryView,
  type CreateBillBody,
  type LocalDate,
} from '@allotr/shared';
import { Button } from '@/components/buttons';
import { ChoiceField, TextField } from '@/components/form-fields';
import { Sheet } from '@/components/sheet';
import { amountExample } from '@/features/quick-entry/draft';
import { useCurrencyOptions } from '@/lib/currency-options';
import { accountsQuery, categoriesQuery, todayQuery } from '@/lib/ledger';
import { errorMessage } from '@/lib/problem';
import {
  billQueryKeys,
  createBill,
  deleteBill,
  updateBill,
} from '@/lib/settings';
import { t } from '@/messages/t';
import {
  accountChoicesFor,
  categoryChoicesFor,
} from '@/screens/transactions/detail/choices.ts';
import {
  defaultBillAccount,
  DUE_DAYS,
  toBillBody,
  type BillDraft,
  type BillErrors,
} from './bill-form-model.ts';
import {
  BesideField,
  FieldPair,
  More,
  SegmentField,
  SheetForm,
  SheetStatus,
} from './form-parts.tsx';

const locale = 'en';

/**
 * Adds a bill (the palette's `new bill`, the Bills tab's `+ bill`), or edits
 * `bill`: its name, how much and which day; where it is paid from and the
 * rest behind `more`.
 */
export function BillSheet({
  bill,
  onClose,
}: {
  bill?: BillView;
  onClose: () => void;
}) {
  const accounts = useQuery(accountsQuery).data?.accounts;
  const categories = useQuery(categoriesQuery).data?.categories;
  const today = useQuery(todayQuery);
  return (
    <Sheet
      isOpen
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={
        bill
          ? t('billForm.editTitle', { name: bill.name })
          : t('billForm.title')
      }
      closeLabel={t('budgetForms.close')}
    >
      {accounts === undefined || categories === undefined || today.isPending ? (
        <SheetStatus>{t('budgetForms.loading')}</SheetStatus>
      ) : (
        <BillForm
          bill={bill}
          accounts={accounts}
          categories={categories}
          today={today.data?.today}
          onClose={onClose}
        />
      )}
    </Sheet>
  );
}

function errorText(
  errors: BillErrors,
  field: keyof BillErrors,
  currency: string,
): string | undefined {
  switch (errors[field]) {
    case undefined:
      return undefined;
    case 'required':
      return field === 'name'
        ? t('billForm.errors.name')
        : t('settings.bills.errors.amountRequired');
    case 'account':
      return t('billForm.errors.account');
    case 'same':
      return t('billForm.errors.priceSame');
    case 'decimals':
      return t('settings.bills.errors.amountDecimals');
    case 'positive':
      return t('settings.bills.errors.amountPositive');
    default:
      return t('settings.bills.errors.amountInvalid', {
        example: amountExample(currency, locale),
      });
  }
}

function firstDraft(
  bill: BillView | undefined,
  accounts: readonly AccountView[],
  today: LocalDate | undefined,
): BillDraft {
  if (bill === undefined)
    return {
      name: '',
      accountId: defaultBillAccount(accounts),
      amount: '',
      // Most bills are added on the day one arrives.
      dueDay: today === undefined ? 1 : Number(today.slice(8, 10)),
      categoryId: '',
      priceCurrency: '',
      price: '',
      active: true,
    };
  return {
    name: bill.name,
    accountId: bill.accountId,
    amount: formatMoneyInput(bill.amount, locale),
    dueDay: bill.dueDay,
    categoryId: bill.categoryId ?? '',
    priceCurrency: bill.price?.currency ?? '',
    price: bill.price ? formatMoneyInput(bill.price, locale) : '',
    active: bill.active,
  };
}

function BillForm({
  bill,
  accounts,
  categories,
  today,
  onClose,
}: {
  bill: BillView | undefined;
  accounts: readonly AccountView[];
  categories: readonly CategoryView[];
  today: LocalDate | undefined;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState(() => firstDraft(bill, accounts, today));
  const [errors, setErrors] = useState<BillErrors>({});
  const [more, setMore] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  /** A changed field drops its error; the rest stay. */
  const patch = (next: Partial<BillDraft>) => {
    setDraft((d) => ({ ...d, ...next }));
    setErrors((now) =>
      Object.fromEntries(
        Object.entries(now).filter(([field]) => !(field in next)),
      ),
    );
  };
  const currencyOptions = useCurrencyOptions(locale);
  const account = accounts.find((a) => a.id === draft.accountId);
  const currency = account?.currency ?? '';
  const categoryChoices = categoryChoicesFor(categories, 'expense');
  const finish = () => {
    for (const queryKey of billQueryKeys)
      void queryClient.invalidateQueries({ queryKey });
    onClose();
  };
  const save = useMutation({
    mutationFn: (body: CreateBillBody) =>
      bill
        ? updateBill(bill.id, {
            ...body,
            price: body.price ?? null,
            categoryId: body.categoryId ?? null,
            active: draft.active,
          })
        : createBill(body),
    onSuccess: finish,
  });
  const remove = useMutation({
    mutationFn: () => deleteBill(bill?.id ?? ''),
    onSuccess: finish,
  });

  if (bill !== undefined && confirmDelete)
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
        submitLabel={t('billForm.deleteAction')}
      >
        <p className="font-ui">
          {t('billForm.deleteTitle', { name: bill.name })}{' '}
          <span className="text-text-muted">{t('billForm.deleteBody')}</span>
        </p>
      </SheetForm>
    );

  const submit = () => {
    const result = toBillBody(draft, accounts, locale);
    if (!result.ok) {
      setErrors(result.errors);
      if (result.errors.accountId ?? result.errors.price) setMore(true);
      return;
    }
    setErrors({});
    save.mutate(result.body);
  };

  return (
    <SheetForm
      label={
        bill
          ? t('billForm.editTitle', { name: bill.name })
          : t('billForm.title')
      }
      onSubmit={submit}
      onClose={onClose}
      pending={save.isPending}
      error={save.isError ? errorMessage(save.error) : null}
      submitLabel={bill ? t('billForm.saveEdit') : t('billForm.save')}
      aside={
        bill === undefined ? null : (
          <Button
            kind="danger"
            onPress={() => {
              setConfirmDelete(true);
            }}
          >
            {t('billForm.delete')}
          </Button>
        )
      }
    >
      <TextField
        label={t('settings.bills.name')}
        value={draft.name}
        onChange={(name) => {
          patch({ name });
        }}
        error={errorText(errors, 'name', currency)}
        autoFocus
      />
      <FieldPair>
        <TextField
          label={t('settings.bills.amountIn', { currency })}
          value={draft.amount}
          inputMode="decimal"
          onChange={(amount) => {
            patch({ amount });
          }}
          error={errorText(errors, 'amount', currency)}
        />
        <BesideField>
          <ChoiceField
            label={t('billForm.dueDay')}
            value={String(draft.dueDay)}
            choices={DUE_DAYS.map((day) => ({
              id: String(day),
              label: t('billForm.dueDayValue', { day }),
            }))}
            placeholder=""
            onChange={(day) => {
              patch({ dueDay: Number(day) });
            }}
          />
        </BesideField>
      </FieldPair>
      {draft.dueDay > 28 ? (
        <p className="font-ui text-text-muted">{t('billForm.shortMonths')}</p>
      ) : null}
      <More
        open={more}
        onToggle={() => {
          setMore(!more);
        }}
        summary={[
          account?.name ?? t('settings.bills.chooseAccount'),
          categoryChoices.find((c) => c.id === draft.categoryId)?.label ??
            t('billForm.noCategory'),
          draft.priceCurrency === ''
            ? ''
            : t('billForm.priceSummary', { currency: draft.priceCurrency }),
          draft.active ? '' : t('billForm.paused'),
        ]}
      >
        <ChoiceField
          label={t('settings.bills.account')}
          value={draft.accountId}
          choices={accountChoicesFor(accounts, [draft.accountId])}
          placeholder={t('settings.bills.chooseAccount')}
          onChange={(accountId) => {
            patch({ accountId });
          }}
          error={errorText(errors, 'accountId', currency)}
        />
        <ChoiceField
          label={t('billForm.category')}
          value={draft.categoryId === '' ? 'none' : draft.categoryId}
          choices={[
            { id: 'none', label: t('billForm.noCategory') },
            ...categoryChoices,
          ]}
          placeholder={t('billForm.noCategory')}
          onChange={(id) => {
            patch({ categoryId: id === 'none' ? '' : id });
          }}
        />
        <ChoiceField
          label={t('billForm.priceCurrency')}
          value={draft.priceCurrency === '' ? 'none' : draft.priceCurrency}
          choices={[
            { id: 'none', label: t('billForm.noPrice') },
            ...currencyOptions.map((o) => ({ id: o.code, label: o.label })),
          ]}
          placeholder={t('billForm.noPrice')}
          onChange={(id) => {
            patch({ priceCurrency: id === 'none' ? '' : id, price: '' });
          }}
        />
        {draft.priceCurrency === '' ? null : (
          <TextField
            label={t('billForm.priceIn', { currency: draft.priceCurrency })}
            value={draft.price}
            inputMode="decimal"
            onChange={(price) => {
              patch({ price });
            }}
            error={errorText(errors, 'price', draft.priceCurrency)}
          />
        )}
        {bill === undefined ? null : (
          <SegmentField
            label={t('billForm.status')}
            value={draft.active ? 'on' : 'off'}
            options={[
              { id: 'on', label: t('billForm.active') },
              { id: 'off', label: t('billForm.paused') },
            ]}
            hint={draft.active ? undefined : t('billForm.pausedHint')}
            onChange={(id) => {
              patch({ active: id === 'on' });
            }}
          />
        )}
      </More>
    </SheetForm>
  );
}
