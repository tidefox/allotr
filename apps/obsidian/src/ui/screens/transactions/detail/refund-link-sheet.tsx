import { chars } from '@/components/row-columns';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type SyntheticEvent } from 'react';
import type { RefundCandidatesView } from '@allotr/shared';
import { Button } from '@/components/buttons';
import { Row } from '@/components/row';
import type { RowColumn } from '@/components/row-columns';
import { Sheet } from '@/components/sheet';
import { rowTexts, rowTitle } from '@/features/ledger/format';
import { ledgerRows } from '@/features/ledger/rows';
import { formatTerminalDate } from '@/features/today/format';
import {
  allAccountsQuery,
  allCategoriesQuery,
  entryQueryKeys,
} from '@/lib/ledger';
import { formatMoney } from '@/lib/format-money';
import { describeProblem } from '@/lib/problem';
import { linkRefund } from '@/lib/refunds';
import { t } from '@/messages/t';
import { FormActions } from './fields.tsx';

const locale = 'en';

const columns: readonly RowColumn[] = [
  { width: chars(7) },
  { width: 'minmax(0, 1fr)' },
  { width: 'auto' },
];

/** Picks the purchase an income entry is the refund of. */
export function RefundLinkSheet({
  incomeId,
  candidates,
  onClose,
  onSaved,
}: {
  incomeId: string;
  candidates: RefundCandidatesView['candidates'];
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  const queryClient = useQueryClient();
  const accounts = useQuery(allAccountsQuery);
  const categories = useQuery(allCategoriesQuery);
  // One candidate needs no choosing.
  const [chosen, setChosen] = useState(
    candidates.length === 1 ? candidates[0]?.transaction.id : undefined,
  );
  const [missing, setMissing] = useState(false);
  const save = useMutation({
    mutationFn: (purchaseId: string) => linkRefund({ purchaseId, incomeId }),
    onSuccess: ({ transaction }) => {
      for (const queryKey of entryQueryKeys)
        void queryClient.invalidateQueries({ queryKey });
      onSaved(transaction.id);
    },
  });
  const rows = ledgerRows(
    candidates.map((c) => c.transaction),
    accounts.data?.accounts ?? [],
    categories.data?.categories ?? [],
  );

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    if (chosen === undefined) {
      setMissing(true);
      return;
    }
    if (!save.isPending) save.mutate(chosen);
  };

  return (
    <Sheet
      isOpen
      onOpenChange={(open) => {
        if (!open && !save.isPending) onClose();
      }}
      title={t('refunds.linkSheetTitle')}
      closeLabel={t('quickEntry.close')}
    >
      <form onSubmit={submit} noValidate className="flex flex-col gap-3 py-3">
        <p className="px-pad font-ui text-text-muted">
          {t('refunds.linkIntro')}
        </p>
        <section aria-label={t('refunds.candidates')} className="flex flex-col">
          {rows.map((row, index) => {
            const candidate = candidates[index];
            if (candidate === undefined) return null;
            return (
              <Row
                key={row.id}
                columns={columns}
                selected={row.id === chosen}
                onPress={() => {
                  setMissing(false);
                  if (save.isError) save.reset();
                  setChosen(row.id);
                }}
                cells={[
                  <span key="day" className="text-text-muted">
                    {formatTerminalDate(row.occurredOn, locale)}
                  </span>,
                  <span key="title" className="font-ui">
                    {rowTexts(row, rowTitle(row)).title}
                  </span>,
                  <span key="left" className="text-text-muted">
                    {t('refunds.left', {
                      amount: formatMoney(
                        candidate.remaining,
                        'symbol',
                        locale,
                      ),
                    })}
                  </span>,
                ]}
              />
            );
          })}
        </section>
        {missing ? (
          <p role="alert" className="px-pad text-negative">
            {t('refunds.chooseOne')}
          </p>
        ) : null}
        {save.isError ? (
          <p role="alert" className="px-pad text-negative">
            {describeProblem(save.error).message}
          </p>
        ) : null}
        <div className="px-pad">
          <FormActions>
            <Button onPress={onClose}>{t('refunds.cancel')}</Button>
            <Button kind="primary" type="submit" isDisabled={save.isPending}>
              {save.isPending ? t('refunds.linking') : t('refunds.link')}
            </Button>
          </FormActions>
        </div>
      </form>
    </Sheet>
  );
}
