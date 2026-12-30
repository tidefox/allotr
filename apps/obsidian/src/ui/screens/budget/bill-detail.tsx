import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import type { BillView, LocalDate } from '@allotr/shared';
import { Amount } from '@/components/amount';
import { Button, Tag } from '@/components/buttons';
import { FormMessage } from '@/components/form-message';
import { Figure } from '@/components/pixels';
import { formatTerminalDate } from '@/features/today/format';
import {
  formatDateWithYear,
  scheduleWords,
} from '@/features/settings/schedule-words';
import { formatMoney } from '@/lib/format-money';
import { accountsQuery, categoriesQuery } from '@/lib/ledger';
import { errorMessage } from '@/lib/problem';
import { billMatchesQuery, billQueryKeys, updateBill } from '@/lib/settings';
import { t } from '@/messages/t';
import { BillCandidates } from './bill-candidates.tsx';
import { dueStatus, type DueItem } from './bills-model.ts';
import { Fact, Facts, SectionHead } from '@/components/facts';
import { DetailPane } from './detail-parts.tsx';

const locale = 'en';

/** `in 2d`, `today`, `3d late`. */
export function whenText(dueOn: LocalDate, today: LocalDate): string {
  const due = dueStatus(dueOn, today);
  if (due.state === 'today') return t('budgetBills.when.today');
  return t(`budgetBills.when.${due.state}`, { days: due.days });
}

/** One bill: the due date it was opened from, its terms and its payments. */
export function BillDetail({
  bill,
  due,
  today,
  sheet,
  paying,
  onPay,
  onUndo,
  onSkip,
  onEdit,
  onLinked,
  onClose,
}: {
  bill: BillView;
  /** The due date this cycle; none for a bill that is not due or paused. */
  due: DueItem | undefined;
  today: LocalDate;
  sheet: boolean;
  paying: boolean;
  onPay: (item: DueItem) => void;
  onUndo: (item: DueItem) => void;
  /** Skips an open due date, or takes the skip back. */
  onSkip: (item: DueItem) => void;
  onEdit: () => void;
  /** An entry already logged was linked to the due date. */
  onLinked: () => void;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const accounts = useQuery(accountsQuery).data?.accounts;
  const categories = useQuery(categoriesQuery).data?.categories;
  const pause = useMutation({
    mutationFn: () => updateBill(bill.id, { active: !bill.active }),
    onSuccess: () => {
      for (const queryKey of billQueryKeys)
        void queryClient.invalidateQueries({ queryKey });
    },
  });
  const amount = due?.amount ?? bill.amount;
  const entry = due?.paymentEntryId ?? null;
  const open = due?.paidOn === null && due.skippedOn === null;
  const late = open && dueStatus(due.dueOn, today).state === 'late';
  const matches = useQuery(billMatchesQuery).data?.matches;
  const suggested =
    open &&
    matches?.some((m) => m.billId === bill.id && m.dueOn === due.dueOn) ===
      true;
  const differs =
    bill.reserve.amountMinor !== amount.amountMinor ||
    bill.reserve.currency !== amount.currency;
  return (
    <DetailPane
      sheet={sheet}
      title={bill.name}
      subtitle={bill.active ? undefined : t('billForm.paused')}
      scroll={t('budgetBills.detailScroll')}
      onClose={onClose}
      actions={
        <>
          <Button
            isDisabled={pause.isPending}
            onPress={() => {
              pause.mutate();
            }}
          >
            {bill.active ? t('billDetail.pause') : t('billDetail.resume')}
          </Button>
          <Button
            aria-label={t('billDetail.editOf', { name: bill.name })}
            onPress={onEdit}
          >
            {t('billDetail.edit')}
          </Button>
        </>
      }
    >
      <Figure text={formatMoney(amount, 'symbol', locale)} />
      {due === undefined ? (
        <p className="text-text-muted">
          {bill.active
            ? t('billDetail.dueEvery', {
                schedule: scheduleWords(bill.schedule),
              })
            : t('billForm.pausedHint')}
        </p>
      ) : due.skippedOn !== null ? (
        <Tag tone="muted">
          {t('budgetBills.skipped.on', {
            date: formatTerminalDate(due.skippedOn, locale),
          })}
        </Tag>
      ) : due.paidOn === null ? (
        <p className={late ? 'text-negative' : 'text-text-muted'}>
          {t('billDetail.due', {
            date: formatTerminalDate(due.dueOn, locale),
            when: whenText(due.dueOn, today),
          })}
        </p>
      ) : (
        <Tag tone="positive">
          {t('budgetBills.paid.on', {
            date: formatTerminalDate(due.paidOn, locale),
          })}
        </Tag>
      )}
      <FormMessage message={pause.isError ? errorMessage(pause.error) : null} />
      {due === undefined ? null : (
        <div className="my-3 flex flex-wrap gap-2">
          {due.skippedOn !== null ? (
            <Button
              kind="plain"
              isDisabled={paying}
              onPress={() => {
                onSkip(due);
              }}
            >
              {t('budgetBills.skipped.undo')}
            </Button>
          ) : due.paidOn === null ? (
            <>
              <Button
                kind={suggested ? 'plain' : 'primary'}
                isDisabled={paying}
                onPress={() => {
                  onPay(due);
                }}
              >
                {paying
                  ? t('budgetBills.paying')
                  : t(
                      suggested
                        ? 'billMatch.recordNew'
                        : 'budgetBills.payAmount',
                      { amount: formatMoney(due.amount, 'symbol', locale) },
                    )}
              </Button>
              <Button
                kind="plain"
                isDisabled={paying}
                onPress={() => {
                  onSkip(due);
                }}
              >
                {t('budgetBills.skip')}
              </Button>
            </>
          ) : (
            <>
              <Button
                kind="plain"
                isDisabled={paying}
                onPress={() => {
                  onUndo(due);
                }}
              >
                {t('budgetBills.paid.undo')}
              </Button>
              {entry === null ? null : (
                <Button
                  kind="bare"
                  onPress={() => {
                    void navigate({ to: '/transactions', search: { entry } });
                  }}
                >
                  {t('budgetBills.paid.show')}
                </Button>
              )}
            </>
          )}
        </div>
      )}
      {open ? <BillCandidates due={due} onLinked={onLinked} /> : null}
      <Facts>
        <Fact label={t('billDetail.account')}>
          {accounts?.find((a) => a.id === bill.accountId)?.name ?? ''}
        </Fact>
        <Fact label={t('billDetail.category')}>
          {categories?.find((c) => c.id === bill.categoryId)?.name ??
            t('billForm.noCategory')}
        </Fact>
        <Fact label={t('billDetail.repeats')}>
          {scheduleWords(bill.schedule)}
        </Fact>
        {bill.active && bill.nextDueOn !== null ? (
          <Fact label={t('billDetail.next')}>
            {formatDateWithYear(bill.nextDueOn, today)}
          </Fact>
        ) : null}
        {bill.price === null ? null : (
          <Fact label={t('billDetail.price')}>
            <Amount amount={bill.price} mode="code" />
          </Fact>
        )}
        {differs ? (
          <Fact label={t('billDetail.reserve')}>
            <Amount amount={bill.reserve} />
          </Fact>
        ) : null}
      </Facts>
      <SectionHead className="-mx-pad" title={t('billDetail.payments')} />
      {bill.payments.length === 0 ? (
        <p className="font-ui text-text-muted">{t('billDetail.none')}</p>
      ) : (
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2">
          {[...bill.payments]
            .sort((a, b) => b.dueOn.localeCompare(a.dueOn))
            .slice(0, 12)
            .map((payment) => (
              <Fact
                key={payment.dueOn}
                label={formatTerminalDate(payment.dueOn, locale)}
              >
                {payment.paid === null ? (
                  t('billDetail.marked')
                ) : (
                  <Amount amount={payment.paid} />
                )}
              </Fact>
            ))}
        </dl>
      )}
    </DetailPane>
  );
}
