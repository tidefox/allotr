import { chars } from '@/components/row-columns';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import type { TransactionView } from '@allotr/shared';
import { Amount } from '@/components/amount';
import { Button } from '@/components/buttons';
import { SectionHead } from '@/components/facts';
import { Row } from '@/components/row';
import type { RowColumn } from '@/components/row-columns';
import { formatTerminalDate } from '@/features/today/format';
import { allCategoriesQuery, entryQueryKeys } from '@/lib/ledger';
import { formatMoney } from '@/lib/format-money';
import { describeProblem } from '@/lib/problem';
import {
  entryRefundsQuery,
  purchaseTitle,
  refundCandidatesQuery,
  unlinkRefund,
} from '@/lib/refunds';
import { t } from '@/messages/t';
import { RefundLinkSheet } from './refund-link-sheet.tsx';
import { RefundSheet, type RefundTarget } from './refund-sheet.tsx';

const locale = 'en';

const columns: readonly RowColumn[] = [
  { width: chars(7) },
  { width: 'minmax(0, 1fr)' },
  { width: 'auto' },
];

/**
 * The refund actions an entry has, and what the detail shows for them (ADR
 * 0045): a purchase its refunds, a refund its purchase, and an income the
 * purchases it could be the refund of.
 */
export function useRefunds(
  entry: TransactionView,
  onOpen: (id: string) => void,
) {
  const queryClient = useQueryClient();
  const live = entry.reversedById === null && entry.replacedById === null;
  const isRefund = entry.refundOf !== undefined;
  const purchase = live && entry.kind === 'expense' && !isRefund;
  const refunds = useQuery(entryRefundsQuery(entry.id, purchase));
  const candidates = useQuery(
    refundCandidatesQuery(entry.id, live && entry.kind === 'income'),
  );
  const [open, setOpen] = useState<'refund' | 'edit' | 'link' | null>(null);
  const unlink = useMutation({
    mutationFn: () => unlinkRefund(entry.id),
    onSuccess: ({ transaction }) => {
      for (const queryKey of entryQueryKeys)
        void queryClient.invalidateQueries({ queryKey });
      onOpen(transaction.id);
    },
  });

  const info = purchase ? refunds.data : undefined;
  const options = candidates.data?.candidates ?? [];
  const target: RefundTarget | null =
    open === 'edit'
      ? { kind: 'edit', refund: entry }
      : open === 'refund' && info?.remaining
        ? {
            kind: 'new',
            purchaseId: entry.id,
            remaining: info.remaining,
            accountId: info.accountId,
          }
        : null;
  const close = () => {
    setOpen(null);
  };
  const saved = (id: string) => {
    setOpen(null);
    // A new refund stays on its purchase, which says what was refunded; an
    // edit or a link replaces the entry on screen.
    if (open !== 'refund') onOpen(id);
  };

  const actions: ReactNode = (
    <>
      {info?.refundable === true ? (
        <Button
          onPress={() => {
            setOpen('refund');
          }}
        >
          {t('refunds.action')}
        </Button>
      ) : null}
      {live && entry.kind === 'income' && options.length > 0 ? (
        <Button
          onPress={() => {
            setOpen('link');
          }}
        >
          {t('refunds.linkAction')}
        </Button>
      ) : null}
      {live && isRefund ? (
        <Button
          onPress={() => {
            setOpen('edit');
          }}
        >
          {t('refunds.editAction')}
        </Button>
      ) : null}
      {live && entry.refundOf?.canUnlink === true ? (
        <Button
          isDisabled={unlink.isPending}
          onPress={() => {
            unlink.mutate();
          }}
        >
          {t('refunds.unlink')}
        </Button>
      ) : null}
    </>
  );

  return {
    actions,
    error: unlink.isError ? describeProblem(unlink.error).message : null,
    info,
    sheets: (
      <>
        {target === null ? null : (
          <RefundSheet target={target} onClose={close} onSaved={saved} />
        )}
        {open === 'link' ? (
          <RefundLinkSheet
            incomeId={entry.id}
            candidates={options}
            onClose={close}
            onSaved={saved}
          />
        ) : null}
      </>
    ),
  };
}

/** A purchase's refunds, or the purchase a refund gave money back for. */
export function RefundsSection({
  entry,
  info,
  onOpen,
}: {
  entry: TransactionView;
  info: ReturnType<typeof useRefunds>['info'];
  onOpen: (id: string) => void;
}) {
  const categories = useQuery(allCategoriesQuery);
  const { refundOf } = entry;
  if (refundOf !== undefined) {
    const name = purchaseTitle(
      refundOf,
      new Map(categories.data?.categories.map((c) => [c.id, c.name])),
      t('refunds.purchaseFallback'),
    );
    return (
      <section
        aria-label={t('refunds.purchaseTitle')}
        className="-mx-pad flex flex-col"
      >
        <SectionHead title={t('refunds.purchaseTitle')} />
        <Row
          columns={columns}
          onPress={() => {
            onOpen(refundOf.purchaseId);
          }}
          cells={[
            <span key="day" className="text-text-muted">
              {formatTerminalDate(refundOf.occurredOn, locale)}
            </span>,
            <span key="name" className="font-ui">
              {name}
            </span>,
            null,
          ]}
        />
      </section>
    );
  }
  if (info === undefined || info.refunds.length === 0) return null;
  return (
    <section
      aria-label={t('refunds.listTitle')}
      className="-mx-pad flex flex-col"
    >
      <SectionHead title={t('refunds.listTitle')} />
      {info.refunded === null || info.cost === null ? null : (
        <p className="px-pad pb-1 font-ui">
          {t('refunds.refunded', {
            refunded: formatMoney(info.refunded, 'symbol', locale),
            cost: formatMoney(info.cost, 'symbol', locale),
          })}
        </p>
      )}
      {info.refunds.map((refund) => (
        <Row
          key={refund.id}
          columns={columns}
          onPress={() => {
            onOpen(refund.id);
          }}
          cells={[
            <span key="day" className="text-text-muted">
              {formatTerminalDate(refund.occurredOn, locale)}
            </span>,
            <span key="name" className="font-ui">
              {t('refunds.title')}
            </span>,
            <Amount
              key="amount"
              amount={refund.amount}
              kind="income"
              locale={locale}
            />,
          ]}
        />
      ))}
    </section>
  );
}
