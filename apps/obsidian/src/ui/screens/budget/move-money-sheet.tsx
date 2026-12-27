import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  isLocalDate,
  localDate,
  type AccountView,
  type LocalDate,
  type PoolView,
} from '@allotr/shared';
import { ChoiceField, TextField } from '@/components/form-fields';
import { Sheet } from '@/components/sheet';
import { amountExample } from '@/features/quick-entry/draft';
import { positive } from '@/features/ious/draft';
import { formatTerminalDate } from '@/features/today/format';
import { poolsQuery } from '@/lib/budgets';
import {
  accountsQuery,
  createTransaction,
  entryQueryKeys,
  todayQuery,
} from '@/lib/ledger';
import { errorMessage } from '@/lib/problem';
import { randomId } from '@/lib/random-id';
import { t } from '@/messages/t';
import { entryDates, presetOf, ON_A_DATE } from './date-presets.ts';
import { DateChoice, More, SheetForm, SheetStatus } from './form-parts.tsx';
import { moveAccounts, type MoveEnds } from './move-money-model.ts';
import { useErrors, type FieldErrors } from './use-errors.ts';

const locale = 'en';

/**
 * Moves money between two of the user's accounts: into a goal, or from one
 * pool to another. A transfer, so it changes no spending.
 */
export function MoveMoneySheet({
  title,
  ends,
  onClose,
}: {
  title: string;
  /** Which accounts are offered; see `moveAccounts`. */
  ends: MoveEnds;
  onClose: () => void;
}) {
  const accounts = useQuery(accountsQuery).data?.accounts;
  const pools = useQuery(poolsQuery).data?.pools;
  const today = useQuery(todayQuery).data?.today;
  return (
    <Sheet
      isOpen
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={title}
      closeLabel={t('budgetForms.close')}
    >
      {accounts === undefined || pools === undefined || today === undefined ? (
        <SheetStatus>{t('budgetForms.loading')}</SheetStatus>
      ) : (
        <MoveForm
          accounts={accounts}
          pools={pools}
          today={today}
          ends={ends}
          onClose={onClose}
        />
      )}
    </Sheet>
  );
}

type Field = 'amount' | 'received' | 'from' | 'to' | 'date';

function MoveForm({
  accounts,
  pools,
  today,
  ends,
  onClose,
}: {
  accounts: readonly AccountView[];
  pools: readonly PoolView[];
  today: LocalDate;
  ends: MoveEnds;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const offered = moveAccounts(accounts, ends);
  const [fromId, setFromId] = useState(offered.from[0]?.id ?? '');
  const [toId, setToId] = useState(
    offered.to.find((a) => a.id !== fromId)?.id ?? '',
  );
  const [amount, setAmount] = useState('');
  const [received, setReceived] = useState('');
  const [date, setDate] = useState<string>(today);
  const [typing, setTyping] = useState(false);
  const [more, setMore] = useState(false);
  // One key for this form, so a retry never moves the money twice.
  const [key] = useState(() => randomId());
  const { errors, check, clear } = useErrors<Field>();
  const from = accounts.find((a) => a.id === fromId);
  const to = accounts.find((a) => a.id === toId);
  const across =
    from !== undefined && to !== undefined && from.currency !== to.currency;
  const move = useMutation({
    mutationFn: (body: Parameters<typeof createTransaction>[0]) =>
      createTransaction(body, key),
    onSuccess: () => {
      for (const queryKey of entryQueryKeys)
        void queryClient.invalidateQueries({ queryKey });
      onClose();
    },
  });

  if (offered.from.length === 0 || offered.to.length === 0)
    return <SheetStatus>{t('budgetMove.noAccount')}</SheetStatus>;

  const wrong = (currency: string) =>
    t('budgetForms.amountError', { example: amountExample(currency, locale) });
  const submit = () => {
    const found: FieldErrors<Field> = {};
    const sent = positive(amount, from?.currency ?? '', locale);
    const arrives = across ? positive(received, to.currency, locale) : null;
    if (from === undefined) found.from = t('budgetMove.errors.from');
    else if (sent === null) found.amount = wrong(from.currency);
    if (to === undefined) found.to = t('budgetMove.errors.to');
    else if (to.id === from?.id) found.to = t('budgetMove.errors.same');
    if (across && arrives === null) found.received = wrong(to.currency);
    if (!isLocalDate(date)) {
      found.date = t('budgetForms.dateError');
      setMore(true);
    }
    if (!check(found) || sent === null) return;
    move.mutate({
      kind: 'transfer',
      fromAccountId: fromId,
      toAccountId: toId,
      sent,
      ...(arrives === null ? {} : { received: arrives }),
      occurredOn: localDate(date),
    });
  };

  const poolName = new Map(pools.map((p) => [p.id, p.name]));
  const choices = (list: readonly AccountView[]) =>
    list.map((a) => ({
      id: a.id,
      label: [a.name, poolName.get(a.poolId) ?? ''].join(' · '),
    }));
  const presets = entryDates(today);
  const preset = presetOf(presets, date);
  return (
    <SheetForm
      onSubmit={submit}
      onClose={onClose}
      pending={move.isPending}
      error={move.isError ? errorMessage(move.error) : null}
      submitLabel={t('budgetMove.save')}
    >
      <TextField
        label={t('budgetMove.amount', { currency: from?.currency ?? '' })}
        value={amount}
        inputMode="decimal"
        autoFocus
        error={errors.amount}
        onChange={(text) => {
          setAmount(text);
          clear('amount');
        }}
      />
      {across ? (
        <TextField
          label={t('budgetMove.received', { currency: to.currency })}
          value={received}
          inputMode="decimal"
          error={errors.received}
          onChange={(text) => {
            setReceived(text);
            clear('received');
          }}
        />
      ) : null}
      <ChoiceField
        label={t('budgetMove.from')}
        value={fromId}
        choices={choices(offered.from)}
        placeholder={t('budgetMove.pick')}
        error={errors.from}
        onChange={(id) => {
          setFromId(id);
          clear('from');
          clear('to');
        }}
      />
      <ChoiceField
        label={t('budgetMove.to')}
        value={toId}
        choices={choices(offered.to)}
        placeholder={t('budgetMove.pick')}
        error={errors.to}
        onChange={(id) => {
          setToId(id);
          clear('to');
        }}
      />
      <More
        open={more}
        onToggle={() => {
          setMore(!more);
        }}
        summary={[
          preset !== ON_A_DATE
            ? (presets.find((p) => p.id === preset)?.label ?? '')
            : isLocalDate(date)
              ? formatTerminalDate(localDate(date), locale)
              : date,
        ]}
      >
        <DateChoice
          label={t('budgetMove.date')}
          value={date}
          presets={presets}
          typing={typing}
          error={errors.date}
          onChange={(value, typed) => {
            setDate(value);
            setTyping(typed);
            clear('date');
          }}
        />
      </More>
    </SheetForm>
  );
}
