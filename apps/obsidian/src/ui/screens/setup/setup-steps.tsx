import {
  paydayRules,
  type AccountView,
  type BillView,
  type LedgerSettingsView,
  type PaydayRule,
  type UpdateLedgerSettingsBody,
} from '@allotr/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState, type ReactNode, type SyntheticEvent } from 'react';
import { RadioButton, RadioField, RadioGroup } from 'react-aria-components';
import { Button } from '@/components/buttons';
import {
  browserRegion,
  localeSample,
  timeZoneOptions,
} from '@/features/settings/region';
import {
  parseBillAmount,
  type AmountError,
} from '@/features/settings/bill-draft';
import { amountExample } from '@/features/quick-entry/draft';
import { IconAddLine, IconCheckLine } from '@/generated/icons';
import { useCurrencyOptions } from '@/lib/currency-options';
import { formatMoney } from '@/lib/format-money';
import { describeProblem } from '@/lib/problem';
import {
  billQueryKeys,
  createBill,
  figureQueryKeys,
  invalidate,
  updateLedgerSettings,
} from '@/lib/settings';
import { cn } from '@/lib/utils';
import { t } from '@/messages/t';
import {
  ChoiceField,
  TextField,
} from '@/screens/transactions/detail/fields.tsx';
import { CreateAccountForm } from '../accounts/create-account-form.tsx';
import { FormMessage } from '@/components/form-message';
import {
  isEmpty,
  MONTH_DAYS,
  paydayChanges,
  regionChanges,
} from './setup-model.ts';

// The steps of setup (FR-W7). Each saves through the same endpoints as
// Settings and Accounts, then calls `onNext`; `onSkip` moves on without
// saving.

export interface StepProps {
  busy: boolean;
  onNext: () => void;
  onSkip: () => void;
  /** Left out on the first step. */
  onBack: (() => void) | undefined;
}

/** Continue, then skip, and Back on the far side. */
function Actions({
  busy,
  primary,
  onSkip,
  onBack,
}: {
  busy: boolean;
  /** Left out, skipping is the only way on. No `onPress` submits the form. */
  primary?:
    { label: string; onPress?: () => void; quiet?: boolean } | undefined;
  onSkip?: (() => void) | undefined;
  onBack: (() => void) | undefined;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 pt-2">
      {primary === undefined ? null : (
        <Button
          kind={primary.quiet === true ? 'plain' : 'primary'}
          className="px-4"
          type={primary.onPress === undefined ? 'submit' : 'button'}
          isDisabled={busy}
          {...(primary.onPress === undefined
            ? {}
            : { onPress: primary.onPress })}
        >
          {busy ? t('setup.saving') : primary.label}
        </Button>
      )}
      {onSkip === undefined ? null : (
        <Button className="px-3" isDisabled={busy} onPress={onSkip}>
          {t('setup.skip')}
        </Button>
      )}
      {onBack === undefined ? null : (
        <Button className="ml-auto px-3" isDisabled={busy} onPress={onBack}>
          {t('setup.back')}
        </Button>
      )}
    </div>
  );
}

function useSaveSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateLedgerSettingsBody) => updateLedgerSettings(body),
    onSuccess: async () => {
      await invalidate(queryClient, figureQueryKeys);
    },
  });
}

export function RegionStep({
  settings,
  busy,
  onNext,
  onSkip,
  onBack,
  detect,
}: StepProps & { settings: LedgerSettingsView; detect: boolean }) {
  // New users start at UTC and en-US; this device knows better. Coming
  // back to the step, the saved choice wins.
  const [detected] = useState<ReturnType<typeof browserRegion>>(() =>
    detect ? browserRegion() : {},
  );
  const [locale, setLocale] = useState(detected.locale ?? settings.locale);
  const [timeZone, setTimeZone] = useState(
    detected.timeZone ?? settings.timeZone,
  );
  const [currency, setCurrency] = useState<string>(settings.defaultCurrency);
  const zones = useMemo(() => timeZoneOptions(timeZone), [timeZone]);
  const currencies = useCurrencyOptions(settings.locale);
  const save = useSaveSettings();
  const problem = save.isError ? describeProblem(save.error) : null;
  const example = localeSample(locale.trim(), currency);
  const reset = () => {
    if (save.isError) save.reset();
  };

  function submit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = regionChanges(settings, {
      locale: locale.trim(),
      timeZone,
      defaultCurrency: currency,
    });
    if (isEmpty(body)) {
      onNext();
      return;
    }
    save.mutate(body, { onSuccess: onNext });
  }

  return (
    <form className="flex flex-col gap-3" onSubmit={submit} noValidate>
      <ChoiceField
        label={t('settings.ledger.currency')}
        value={currency}
        choices={currencies.map((o) => ({ id: o.code, label: o.label }))}
        placeholder={t('accounts.create.errors.currencyRequired')}
        onChange={(id) => {
          setCurrency(id);
          reset();
        }}
        error={problem?.fields.defaultCurrency}
      />
      <p className="mt-2 font-ui text-text-muted">{t('setup.region.device')}</p>
      <ChoiceField
        label={t('settings.ledger.timeZone')}
        value={timeZone}
        choices={zones.map((zone) => ({ id: zone, label: zone }))}
        placeholder={timeZone}
        onChange={(id) => {
          setTimeZone(id);
          reset();
        }}
        error={problem?.fields.timeZone}
      />
      <TextField
        label={t('settings.ledger.locale')}
        value={locale}
        onChange={(next) => {
          setLocale(next);
          reset();
        }}
        error={problem?.fields.locale}
      />
      <p className="-mt-2 font-ui text-text-muted">
        {example === null
          ? t('settings.ledger.localeUnknown')
          : t('settings.ledger.localeSample', { sample: example })}
      </p>
      <FormMessage message={problem?.message ?? null} />
      <Actions
        busy={busy || save.isPending}
        primary={{ label: t('setup.continue') }}
        onSkip={onSkip}
        onBack={onBack}
      />
    </form>
  );
}

const dayChoices = MONTH_DAYS.map((n) => ({ id: String(n), label: String(n) }));

export function PaydayStep({
  settings,
  busy,
  onNext,
  onSkip,
  onBack,
}: StepProps & { settings: LedgerSettingsView }) {
  const [rule, setRule] = useState<PaydayRule>(settings.paydayRule);
  const [day, setDay] = useState(settings.paydayDay);
  const save = useSaveSettings();
  const problem = save.isError ? describeProblem(save.error) : null;
  const reset = () => {
    if (save.isError) save.reset();
  };

  function submit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = paydayChanges(settings, rule, day);
    if (isEmpty(body)) {
      onNext();
      return;
    }
    save.mutate(body, { onSuccess: onNext });
  }

  return (
    <form className="flex flex-col gap-3" onSubmit={submit} noValidate>
      <RadioGroup
        aria-label={t('settings.payday.rule')}
        value={rule}
        onChange={(id) => {
          const next = paydayRules.find((r) => r === id);
          if (next !== undefined) setRule(next);
          reset();
        }}
        className="flex flex-col gap-1"
      >
        {paydayRules.map((id) => (
          <RadioField key={id} value={id}>
            <RadioButton className="press flex cursor-pointer gap-3 bg-card px-3 py-2 hover:bg-card-raised selected:bg-selection">
              {({ isSelected }) => (
                <>
                  <span
                    aria-hidden="true"
                    className={cn(
                      'mt-1 size-4 shrink-0 border-2',
                      isSelected
                        ? 'border-primary bg-primary'
                        : 'border-outline',
                    )}
                  />
                  <span className="min-w-0">
                    <span
                      className={cn('block', isSelected && 'font-semibold')}
                    >
                      {t(`settings.payday.rules.${id}`)}
                    </span>
                    <span className="block font-ui text-text-muted">
                      {t(`setup.payday.hints.${id}`)}
                    </span>
                  </span>
                </>
              )}
            </RadioButton>
          </RadioField>
        ))}
      </RadioGroup>
      {rule === 'last-working-day' ? null : (
        <>
          <ChoiceField
            label={
              rule === 'manual'
                ? t('settings.payday.dayManual')
                : t('settings.payday.day')
            }
            value={String(day)}
            choices={dayChoices}
            placeholder={String(day)}
            onChange={(id) => {
              setDay(Number(id));
              reset();
            }}
            error={problem?.fields.paydayDay}
          />
          <p className="-mt-2 font-ui text-text-muted">
            {t('settings.payday.dayHint')}
          </p>
        </>
      )}
      <FormMessage message={problem?.message ?? null} />
      <Actions
        busy={busy || save.isPending}
        primary={{ label: t('setup.continue') }}
        onSkip={onSkip}
        onBack={onBack}
      />
    </form>
  );
}

/** What the step has added so far: one line each. */
function AddedList({ items }: { items: readonly [string, ReactNode][] }) {
  if (items.length === 0) return null;
  return (
    <section aria-label={t('setup.added')}>
      <h3 className="text-text-muted">{t('setup.added')}</h3>
      <ul>
        {items.map(([key, content]) => (
          <li key={key} className="flex min-h-row items-center gap-2">
            <IconCheckLine
              aria-hidden="true"
              className="size-4 shrink-0 text-positive"
            />
            {content}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Moves on: a step with nothing added yet reads as skipped. */
function Next({
  busy,
  added,
  last = false,
  onNext,
  onSkip,
  onBack,
}: StepProps & { added: boolean; last?: boolean }) {
  return (
    <Actions
      busy={busy}
      primary={
        added || last
          ? {
              label: last ? t('setup.finish') : t('setup.continue'),
              onPress: onNext,
              // Until something is added, adding is the step's main action.
              quiet: !added,
            }
          : undefined
      }
      onSkip={added || last ? undefined : onSkip}
      onBack={onBack}
    />
  );
}

/**
 * The form of a step that can add several. After the first one it folds into
 * a button, so what comes next is to continue.
 */
function AddMore({
  label,
  folded,
  onOpen,
  children,
}: {
  label: string;
  folded: boolean;
  onOpen: () => void;
  children: ReactNode;
}) {
  return folded ? (
    <div>
      <Button icon={IconAddLine} className="px-3" onPress={onOpen}>
        {label}
      </Button>
    </div>
  ) : (
    children
  );
}

export function AccountsStep({
  group,
  accounts,
  settings,
  today,
  busy,
  onNext,
  onSkip,
  onBack,
  onAnnounce,
}: StepProps & {
  group: AccountView['budgetGroup'];
  accounts: readonly AccountView[];
  settings: LedgerSettingsView;
  today: string;
  onAnnounce: (message: string) => void;
}) {
  const [creating, setCreating] = useState(false);
  const [adding, setAdding] = useState(false);
  const mine = accounts.filter((a) => a.budgetGroup === group && !a.archived);

  return (
    <div className="flex flex-col gap-3">
      <AddedList
        items={mine.map((a) => [
          a.id,
          <>
            <span className="min-w-0 flex-1 truncate font-ui">{a.name}</span>
            <span className="num shrink-0">
              {formatMoney(a.balance, 'symbol', settings.locale)}
            </span>
          </>,
        ])}
      />
      <AddMore
        label={t('setup.addAccount')}
        folded={mine.length > 0 && !adding}
        onOpen={() => {
          setAdding(true);
        }}
      >
        <div className="[&>form]:max-w-none">
          <CreateAccountForm
            group={group}
            autoFocus={adding}
            settings={settings}
            today={today}
            onBusyChange={setCreating}
            onCreated={(account) => {
              setAdding(false);
              onAnnounce(t('setup.announceAdded', { name: account.name }));
            }}
          />
        </div>
      </AddMore>
      <Next
        busy={busy || creating}
        added={mine.length > 0}
        onNext={onNext}
        onSkip={onSkip}
        onBack={onBack}
      />
    </div>
  );
}

function amountErrorText(
  error: AmountError,
  currency: string,
  locale: string,
): string {
  switch (error) {
    case 'required':
      return t('settings.bills.errors.amountRequired');
    case 'decimals':
      return t('settings.bills.errors.amountDecimals');
    case 'positive':
      return t('settings.bills.errors.amountPositive');
    case 'invalid':
      return t('settings.bills.errors.amountInvalid', {
        example: amountExample(currency, locale),
      });
  }
}

function BillForm({
  accounts,
  locale,
  autoFocus,
  onDone,
  onBusyChange,
}: {
  accounts: readonly AccountView[];
  locale: string;
  autoFocus: boolean;
  onDone: (name: string) => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const open = accounts.filter((a) => !a.archived);
  const [name, setName] = useState('');
  const [accountId, setAccountId] = useState(
    open.find((a) => a.budgetGroup === 'on')?.id ?? open[0]?.id ?? '',
  );
  const [amount, setAmount] = useState('');
  const [dueDay, setDueDay] = useState(1);
  const [errors, setErrors] = useState<{ name?: string; amount?: string }>({});
  const currency = open.find((a) => a.id === accountId)?.currency ?? '';
  const save = useMutation({
    mutationFn: createBill,
    onSuccess: async () => {
      await invalidate(queryClient, billQueryKeys);
    },
  });
  const problem = save.isError ? describeProblem(save.error) : null;

  function submit(event: SyntheticEvent) {
    event.preventDefault();
    if (save.isPending) return;
    const parsed = parseBillAmount(amount, currency, locale);
    const next = {
      ...(name.trim() === ''
        ? { name: t('accounts.create.errors.nameRequired') }
        : {}),
      ...(parsed.ok
        ? {}
        : { amount: amountErrorText(parsed.error, currency, locale) }),
    };
    setErrors(next);
    if (!parsed.ok || next.name !== undefined) return;
    onBusyChange(true);
    save.mutate(
      { name: name.trim(), accountId, amount: parsed.amount, dueDay },
      {
        onSuccess: (saved) => {
          onBusyChange(false);
          setName('');
          setAmount('');
          onDone(saved.name);
        },
        onError: () => {
          onBusyChange(false);
        },
      },
    );
  }

  return (
    <form className="flex flex-col gap-3" onSubmit={submit} noValidate>
      <TextField
        label={t('settings.bills.name')}
        value={name}
        onChange={(next) => {
          setName(next);
          if (save.isError) save.reset();
        }}
        error={errors.name ?? problem?.fields.name}
        autoFocus={autoFocus}
      />
      <ChoiceField
        label={t('settings.bills.account')}
        value={accountId}
        choices={open.map((a) => ({ id: a.id, label: a.name }))}
        placeholder={t('settings.bills.chooseAccount')}
        onChange={setAccountId}
      />
      <TextField
        label={
          currency === ''
            ? t('settings.bills.amount')
            : t('settings.bills.amountIn', { currency })
        }
        value={amount}
        inputMode="decimal"
        onChange={setAmount}
        error={errors.amount}
      />
      <ChoiceField
        label={t('settings.bills.dueDay')}
        value={String(dueDay)}
        choices={dayChoices}
        placeholder={String(dueDay)}
        onChange={(id) => {
          setDueDay(Number(id));
        }}
      />
      <FormMessage message={problem?.message ?? null} />
      <div>
        <Button kind="primary" type="submit" isDisabled={save.isPending}>
          {t('settings.bills.addSubmit')}
        </Button>
      </div>
    </form>
  );
}

export function BillsStep({
  bills,
  accounts,
  locale,
  busy,
  onNext,
  onSkip,
  onBack,
  onAnnounce,
}: StepProps & {
  bills: readonly BillView[];
  accounts: readonly AccountView[];
  locale: string;
  onAnnounce: (message: string) => void;
}) {
  const [saving, setSaving] = useState(false);
  const [adding, setAdding] = useState(false);
  const hasAccounts = accounts.some((a) => !a.archived);

  return (
    <div className="flex flex-col gap-3">
      <AddedList
        items={bills.map((bill) => [
          bill.id,
          <>
            <span className="min-w-0 flex-1 truncate font-ui">{bill.name}</span>
            <span className="num shrink-0">
              {formatMoney(bill.amount, 'symbol', locale)}
            </span>
          </>,
        ])}
      />
      {hasAccounts ? (
        <AddMore
          label={t('setup.addBill')}
          folded={bills.length > 0 && !adding}
          onOpen={() => {
            setAdding(true);
          }}
        >
          <BillForm
            accounts={accounts}
            locale={locale}
            autoFocus={adding}
            onBusyChange={setSaving}
            onDone={(name) => {
              setAdding(false);
              onAnnounce(t('setup.announceAdded', { name }));
            }}
          />
        </AddMore>
      ) : (
        <p className="font-ui text-text-muted">{t('setup.bills.noAccounts')}</p>
      )}
      <Next
        busy={busy || saving}
        added={bills.length > 0}
        last
        onNext={onNext}
        onSkip={onSkip}
        onBack={onBack}
      />
    </div>
  );
}
