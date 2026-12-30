import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { formatMoneyInput, money, type Money } from '@allotr/shared';
import { Button } from '@/components/buttons';
import { TextField } from '@/components/form-fields';
import { Sheet } from '@/components/sheet';
import { positive } from '@/features/ious/draft';
import { amountExample } from '@/features/quick-entry/draft';
import { formatDay } from '@/features/today/format';
import { formatMoney } from '@/lib/format-money';
import { errorMessage } from '@/lib/problem';
import { billQueryKeys, payBill, payBills } from '@/lib/settings';
import { t } from '@/messages/t';
import type { DueItem } from './bills-model.ts';
import { SegmentField, SheetForm } from './form-parts.tsx';
import { useErrors } from './use-errors.ts';

const locale = 'en';

type Kind = 'all' | 'part';

/**
 * Pays a due date with an amount of the user's choosing, and others of the
 * same account with it, as one entry. Each amount is prefilled with what is
 * left; a lower one settles the due date unless the user says it is a part.
 */
export function BillPaySheet({
  due,
  others,
  adding,
  onPaid,
  onClose,
}: {
  due: DueItem;
  /** Other open due dates paid from the same account. */
  others: readonly DueItem[];
  /** Opened to pay others too, so they are offered at the top. */
  adding: boolean;
  onPaid: () => void;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [added, setAdded] = useState<readonly string[]>([]);
  const [typed, setTyped] = useState<Readonly<Record<string, string>>>({});
  const [kinds, setKinds] = useState<Readonly<Record<string, Kind>>>({});
  const { errors, check, clear } = useErrors<string>();

  const lines = [due, ...others.filter((o) => added.includes(o.id))];
  const textOf = (item: DueItem) =>
    typed[item.id] ?? formatMoneyInput(item.amount, locale);
  const amountOf = (item: DueItem): Money | null =>
    positive(textOf(item), item.amount.currency, locale);
  const isPart = (item: DueItem) => {
    const amount = amountOf(item);
    return (
      amount !== null &&
      amount.amountMinor < item.amount.amountMinor &&
      kinds[item.id] === 'part'
    );
  };

  const save = useMutation({
    mutationFn: async (paying: readonly { item: DueItem; amount: Money }[]) => {
      const [first] = paying;
      if (first !== undefined && paying.length === 1) {
        await payBill(first.item.billId, {
          dueOn: first.item.dueOn,
          paid: first.amount,
          ...(isPart(first.item) ? { part: true } : {}),
        });
        return;
      }
      await payBills({
        lines: paying.map(({ item, amount }) => ({
          billId: item.billId,
          dueOn: item.dueOn,
          amount,
          ...(isPart(item) ? { part: true } : {}),
        })),
      });
    },
    onSuccess: async () => {
      await Promise.all(
        [...billQueryKeys, ['transactions']].map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      );
      onPaid();
    },
  });

  const submit = () => {
    const found: Record<string, string> = {};
    const paying = lines.flatMap((item) => {
      const amount = amountOf(item);
      if (amount === null) {
        found[item.id] = t('budgetForms.amountError', {
          example: amountExample(item.amount.currency, locale),
        });
        return [];
      }
      return [{ item, amount }];
    });
    if (!check(found)) return;
    save.mutate(paying);
  };

  // A sum of what is being typed (ADR 0030); one account, so one currency.
  const total = money(
    lines.reduce((sum, item) => sum + (amountOf(item)?.amountMinor ?? 0), 0),
    due.amount.currency,
  );
  const offered = others.filter((o) => !added.includes(o.id));
  const offers =
    offered.length === 0 ? null : (
      <section aria-label={t('billPay.alsoPay')} className="flex flex-col">
        <span className="text-text-muted">{t('billPay.alsoPay')}</span>
        <ul>
          {offered.map((item) => (
            <li key={item.id} className="flex min-h-hit items-center gap-2">
              <span className="min-w-0 flex-1 truncate font-ui">
                {t('billPay.due', {
                  name: item.name,
                  date: formatDay(item.dueOn, locale),
                })}
              </span>
              <span className="shrink-0">
                {formatMoney(item.amount, 'symbol', locale)}
              </span>
              <Button
                kind="plain"
                aria-label={t('billPay.addOf', {
                  name: item.name,
                  date: formatDay(item.dueOn, locale),
                })}
                onPress={() => {
                  setAdded([...added, item.id]);
                }}
              >
                {t('billPay.add')}
              </Button>
            </li>
          ))}
        </ul>
      </section>
    );

  return (
    <Sheet
      isOpen
      onOpenChange={(open) => {
        if (!open && !save.isPending) onClose();
      }}
      title={t('billPay.title', { name: due.name })}
      closeLabel={t('budgetForms.close')}
    >
      <SheetForm
        onSubmit={submit}
        onClose={onClose}
        pending={save.isPending}
        error={save.isError ? errorMessage(save.error) : null}
        submitLabel={t('billPay.save', {
          amount: formatMoney(total, 'symbol', locale),
        })}
      >
        {adding && added.length === 0 ? offers : null}
        {lines.map((item, at) => {
          const amount = amountOf(item);
          const lower =
            amount !== null && amount.amountMinor < item.amount.amountMinor;
          const date = formatDay(item.dueOn, locale);
          return (
            <div key={item.id} className="flex flex-col gap-2">
              <TextField
                label={t('billPay.amount', {
                  name: item.name,
                  date,
                  currency: item.amount.currency,
                })}
                value={textOf(item)}
                inputMode="decimal"
                autoFocus={at === 0 && !adding}
                error={errors[item.id]}
                onChange={(text) => {
                  setTyped({ ...typed, [item.id]: text });
                  clear(item.id);
                }}
              />
              {lower ? (
                <SegmentField<Kind>
                  label={t('billPay.kind', { name: item.name })}
                  value={kinds[item.id] ?? 'all'}
                  options={[
                    { id: 'all', label: t('billPay.all') },
                    { id: 'part', label: t('billPay.part') },
                  ]}
                  hint={t(
                    kinds[item.id] === 'part'
                      ? 'billPay.partHint'
                      : 'billPay.allHint',
                  )}
                  onChange={(kind) => {
                    setKinds({ ...kinds, [item.id]: kind });
                  }}
                />
              ) : null}
              {at === 0 ? null : (
                <Button
                  kind="bare"
                  className="self-start text-text-muted"
                  aria-label={t('billPay.removeOf', { name: item.name, date })}
                  onPress={() => {
                    setAdded(added.filter((id) => id !== item.id));
                    clear(item.id);
                  }}
                >
                  {t('billPay.remove')}
                </Button>
              )}
            </div>
          );
        })}
        {adding && added.length === 0 ? null : offers}
      </SheetForm>
    </Sheet>
  );
}
