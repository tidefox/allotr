import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type SyntheticEvent } from 'react';
import {
  formatMoneyInput,
  localDateSchema,
  MoneyError,
  parseMoney,
  type Money,
  type TransactionView,
} from '@allotr/shared';
import { Button } from '@/components/buttons';
import { Sheet } from '@/components/sheet';
import { allAccountsQuery, entryQueryKeys, todayQuery } from '@/lib/ledger';
import { unsettledBy, unsettledByNew } from '@/features/ledger/reconciled';
import { formatMoney } from '@/lib/format-money';
import { describeProblem } from '@/lib/problem';
import { randomId } from '@/lib/random-id';
import { createRefund, editRefund } from '@/lib/refunds';
import { t } from '@/messages/t';
import { accountChoicesFor } from './choices.ts';
import { ChoiceField, FormActions, formClass, TextField } from './fields.tsx';
import { ReconciledNotice } from './reconciled-notice.tsx';

const locale = 'en';

/** What the sheet starts from: a new refund of a purchase, or one to edit. */
export type RefundTarget =
  | {
      kind: 'new';
      purchaseId: string;
      remaining: Money;
      accountId: string | null;
    }
  | { kind: 'edit'; refund: TransactionView };

/** The refund's own side: what arrived, and where. */
function ownSide(entry: TransactionView) {
  return entry.postings.find((p) => p.systemRole === null);
}

/**
 * Amount, day, account and note of a refund. The amount starts at all that
 * is left; the server refuses more, and says how much that is.
 */
export function RefundSheet({
  target,
  onClose,
  onSaved,
}: {
  target: RefundTarget;
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  const queryClient = useQueryClient();
  const accounts = useQuery(allAccountsQuery);
  const today = useQuery(todayQuery).data?.today;
  const side = target.kind === 'edit' ? ownSide(target.refund) : undefined;
  const start =
    target.kind === 'new' ? target.remaining : (side?.amount ?? null);
  const currency = start?.currency ?? '';
  const [amount, setAmount] = useState(
    start === null ? '' : formatMoneyInput(start, locale),
  );
  const [day, setDay] = useState<string | null>(
    target.kind === 'edit' ? target.refund.occurredOn : null,
  );
  const [accountId, setAccountId] = useState(
    target.kind === 'new' ? (target.accountId ?? '') : (side?.accountId ?? ''),
  );
  const [note, setNote] = useState(
    target.kind === 'edit' ? (target.refund.note ?? '') : '',
  );
  const [errors, setErrors] = useState<{ amount?: string; date?: string }>({});
  const key = useRef(randomId());
  const occurredOn = day ?? today ?? '';

  const save = useMutation({
    mutationFn: (body: {
      amount: Money;
      occurredOn: ReturnType<typeof localDateSchema.parse>;
      accountId: string;
      note: string;
    }) =>
      target.kind === 'new'
        ? createRefund({ purchaseId: target.purchaseId, ...body }, key.current)
        : editRefund(target.refund.id, body),
    onSuccess: ({ transaction }) => {
      for (const queryKey of entryQueryKeys)
        void queryClient.invalidateQueries({ queryKey });
      onSaved(transaction.id);
    },
  });

  const unsettled =
    target.kind === 'new'
      ? unsettledByNew(
          accounts.data?.accounts ?? [],
          [{ accountId, on: occurredOn, amount: `+${amount.trim()}` }],
          today ?? '',
        )
      : start === null
        ? []
        : unsettledBy(
            accounts.data?.accounts ?? [],
            [
              {
                accountId: side?.accountId ?? '',
                on: target.refund.occurredOn,
                amount: formatMoneyInput(start, locale),
              },
            ],
            [{ accountId, on: occurredOn, amount: amount.trim() }],
          );

  const change = (set: (value: string) => void) => (value: string) => {
    if (save.isError) save.reset();
    set(value);
  };

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    if (save.isPending) return;
    const found: typeof errors = {};
    let value: Money | null = null;
    try {
      value = parseMoney(amount, currency, locale);
      if (value.amountMinor <= 0) {
        found.amount = t('refunds.errors.positive');
      }
    } catch (caught) {
      if (!(caught instanceof MoneyError)) throw caught;
      found.amount = t('refunds.errors.amount');
    }
    const date = localDateSchema.safeParse(occurredOn);
    if (!date.success) found.date = t('refunds.errors.date');
    setErrors(found);
    if (value === null || !date.success || found.amount !== undefined) return;
    save.mutate({
      amount: value,
      occurredOn: date.data,
      accountId,
      note: note.trim(),
    });
  };

  return (
    <Sheet
      isOpen
      onOpenChange={(open) => {
        if (!open && !save.isPending) onClose();
      }}
      title={t(
        target.kind === 'new' ? 'refunds.sheetTitle' : 'refunds.editTitle',
      )}
      closeLabel={t('quickEntry.close')}
    >
      <form onSubmit={submit} noValidate className={formClass}>
        {target.kind === 'new' ? (
          <p className="font-ui text-text-muted">
            {t('refunds.intro', {
              amount: formatMoney(target.remaining, 'symbol', locale),
            })}
          </p>
        ) : null}
        <TextField
          label={t('refunds.amount', { currency })}
          value={amount}
          onChange={change(setAmount)}
          error={errors.amount}
          inputMode="decimal"
          autoFocus
        />
        <TextField
          label={t('refunds.date')}
          value={occurredOn}
          onChange={change(setDay)}
          error={errors.date}
          placeholder={t('refunds.dateFormat')}
        />
        <ChoiceField
          label={t('refunds.account')}
          value={accountId}
          // Only an account in the purchase's currency can take it.
          choices={accountChoicesFor(
            (accounts.data?.accounts ?? []).filter(
              (a) => a.currency === currency,
            ),
            [accountId],
          )}
          placeholder={t('refunds.chooseAccount')}
          onChange={change(setAccountId)}
        />
        <TextField
          label={t('refunds.note')}
          value={note}
          onChange={change(setNote)}
        />
        <ReconciledNotice
          accounts={unsettled}
          when={target.kind === 'new' ? 'new' : 'before'}
        />
        {save.isError ? (
          <p role="alert" className="text-negative">
            {describeProblem(save.error).message}
          </p>
        ) : null}
        <FormActions>
          <Button onPress={onClose}>{t('refunds.cancel')}</Button>
          <Button
            kind="primary"
            type="submit"
            isDisabled={save.isPending || accountId === ''}
          >
            {save.isPending ? t('refunds.saving') : t('refunds.save')}
          </Button>
        </FormActions>
      </form>
    </Sheet>
  );
}
