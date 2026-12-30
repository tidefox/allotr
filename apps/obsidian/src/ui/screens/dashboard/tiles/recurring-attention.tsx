import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  formatMoneyInput,
  isLocalDate,
  type LocalDate,
  type LogRecurringBody,
  type Money,
  type RecurringView,
} from '@allotr/shared';
import { TextField } from '@/components/form-fields';
import { Sheet } from '@/components/sheet';
import { parseBillAmount } from '@/features/settings/bill-draft';
import { amountExample } from '@/features/quick-entry/draft';
import { accountsQuery, categoriesQuery, entryQueryKeys } from '@/lib/ledger';
import { errorMessage } from '@/lib/problem';
import { logRecurring, skipRecurring } from '@/lib/settings';
import { t } from '@/messages/t';
import { SheetForm } from '@/screens/budget/form-parts.tsx';
import { recurringName } from '@/screens/budget/recurring-model.ts';

const locale = 'en';

export type RecurringAct =
  | { kind: 'log'; id: string; dueOn: LocalDate; body: LogRecurringBody }
  | { kind: 'skip'; id: string; dueOn: LocalDate };

/** Logs, links or skips a waiting due date; the lists are asked again. */
export function useRecurringAct(onDone?: () => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (act: RecurringAct) => {
      if (act.kind === 'skip') await skipRecurring(act.id, act.dueOn);
      else await logRecurring(act.id, act.dueOn, act.body);
    },
    onSuccess: async () => {
      onDone?.();
      await Promise.all(
        [...entryQueryKeys, ['today'], ['reminders']].map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      );
    },
  });
}

/** What names a waiting item. */
export function useRecurringName() {
  const accounts = useQuery(accountsQuery).data?.accounts ?? [];
  const categories = useQuery(categoriesQuery).data?.categories ?? [];
  return (item: RecurringView) => recurringName(item, accounts, categories);
}

/** Log a due date with another amount or day. */
export function RecurringLogSheet({
  item,
  dueOn,
  name,
  onClose,
}: {
  item: RecurringView;
  dueOn: LocalDate;
  name: string;
  onClose: () => void;
}) {
  const [amount, setAmount] = useState(() =>
    formatMoneyInput(item.amount, locale),
  );
  const [received, setReceived] = useState(() =>
    item.received === null ? '' : formatMoneyInput(item.received, locale),
  );
  const [day, setDay] = useState<string>(dueOn);
  const [tried, setTried] = useState(false);
  const act = useRecurringAct(onClose);
  const title = t('recurring.changeTitle', { name });
  const read = (text: string, money: Money) =>
    parseBillAmount(text, money.currency, locale);
  const sent = read(amount, item.amount);
  const got = item.received === null ? null : read(received, item.received);
  const wrong = (money: Money) =>
    t('settings.bills.errors.amountInvalid', {
      example: amountExample(money.currency, locale),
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
      <SheetForm
        label={title}
        submitLabel={t('recurring.logAction')}
        pending={act.isPending}
        error={act.isError ? errorMessage(act.error) : null}
        onClose={onClose}
        onSubmit={() => {
          setTried(true);
          const date = day.trim();
          if (!sent.ok || (got !== null && !got.ok) || !isLocalDate(date))
            return;
          act.mutate({
            kind: 'log',
            id: item.id,
            dueOn,
            body: {
              amount: sent.amount,
              ...(got === null ? {} : { received: got.amount }),
              occurredOn: date,
            },
          });
        }}
      >
        <TextField
          label={t('recurring.amountIn', { currency: item.amount.currency })}
          value={amount}
          inputMode="decimal"
          onChange={setAmount}
          error={tried && !sent.ok ? wrong(item.amount) : undefined}
          autoFocus
        />
        {item.received === null ? null : (
          <TextField
            label={t('recurring.receivedIn', {
              currency: item.received.currency,
            })}
            value={received}
            inputMode="decimal"
            onChange={setReceived}
            error={
              tried && got !== null && !got.ok
                ? wrong(item.received)
                : undefined
            }
          />
        )}
        <TextField
          label={t('recurring.day')}
          value={day}
          onChange={setDay}
          error={
            tried && !isLocalDate(day.trim())
              ? t('budgetForms.dateError')
              : undefined
          }
        />
      </SheetForm>
    </Sheet>
  );
}
