import { chars } from '@/components/row-columns';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  money,
  type IouSettlementView,
  type IouView,
  type Money,
} from '@allotr/shared';
import { Amount } from '@/components/amount';
import { Button, Tag } from '@/components/buttons';
import { FormMessage } from '@/components/form-message';
import { MenuButton, MenuItem } from '@/components/menu';
import { Figure } from '@/components/pixels';
import { Row } from '@/components/row';
import type { RowColumn } from '@/components/row-columns';
import { IconMore2Line } from '@/generated/icons';
import { formatDay, formatTerminalDate } from '@/features/today/format';
import { iouQueryKeys } from '@/lib/ious';
import { formatMoney } from '@/lib/format-money';
import { reverseTransaction } from '@/lib/ledger';
import { errorMessage } from '@/lib/problem';
import { cn } from '@/lib/utils';
import { t } from '@/messages/t';
import { moneyTrack, textTrack } from './columns.ts';
import { SectionHead } from '@/components/facts';
import { DetailPane } from './detail-parts.tsx';
import type { IouFlow } from './iou-sheets.tsx';
import type { IouLine, Person } from './ious-model.ts';

const locale = 'en';

/** `12d late`, `due oct 20`, or `no due date`. */
export function dueText(iou: {
  dueOn: IouView['dueOn'];
  daysOverdue: number;
}): string {
  if (iou.daysOverdue > 0)
    return t('budgetGoalsIous.ious.late', { count: iou.daysOverdue });
  return iou.dueOn === null
    ? t('budgetGoalsIous.ious.noDue')
    : t('budgetGoalsIous.ious.due', {
        date: formatTerminalDate(iou.dueOn, locale),
      });
}

function kindLabel(settlement: IouSettlementView, iou: IouView): string {
  if (settlement.kind === 'write-off')
    return t('budgetGoalsIous.ious.writtenOff');
  return iou.direction === 'owed-to-me'
    ? t('budgetGoalsIous.ious.repaid')
    : t('budgetGoalsIous.ious.paidBack');
}

/**
 * One person: what is open either way with the button that settles it, then
 * every IOU with its payments.
 */
export function PersonDetail({
  person,
  sheet,
  onFlow,
  onClose,
}: {
  person: Person;
  sheet: boolean;
  onFlow: (flow: IouFlow) => void;
  onClose: () => void;
}) {
  // One set of tracks for every IOU, so dates and amounts line up.
  const columns: readonly RowColumn[] = [
    {
      width: textTrack(
        person.ious.flatMap((iou) =>
          [iou.recordedOn, ...iou.settlements.map((s) => s.on)].map((date) =>
            formatTerminalDate(date, locale),
          ),
        ),
      ),
    },
    { width: 'minmax(0, 1fr)' },
    { width: chars(8) },
    {
      width: `calc(${moneyTrack(person.ious.map((iou) => iou.amount))} + var(--u))`,
    },
  ];
  return (
    <DetailPane
      sheet={sheet}
      title={person.name}
      scroll={t('budgetGoalsIous.ious.detailScroll')}
      onClose={onClose}
    >
      {person.settled ? (
        <Tag tone="positive">{t('budgetGoalsIous.ious.allSettled')}</Tag>
      ) : (
        <div className="flex flex-col gap-4">
          {person.lines.map((line) => (
            <OpenLine key={line.id} line={line} onFlow={onFlow} />
          ))}
        </div>
      )}
      <div className="mt-4">
        <SectionHead
          className="-mx-pad"
          title={t('budgetGoalsIous.ious.history')}
        />
      </div>
      <div className="-mx-pad flex flex-col gap-1">
        {person.ious.map((iou) => (
          <IouBlock key={iou.id} iou={iou} columns={columns} onFlow={onFlow} />
        ))}
      </div>
    </DetailPane>
  );
}

function OpenLine({
  line,
  onFlow,
}: {
  line: IouLine;
  onFlow: (flow: IouFlow) => void;
}) {
  const toMe = line.direction === 'owed-to-me';
  const [oldest] = line.ious;
  const offered = line.ious.find((iou) => iou.writeOffOffered);
  return (
    <div>
      <Figure
        text={formatMoney(line.amount, 'symbol', locale)}
        className={toMe ? 'text-positive' : 'text-negative'}
      />
      <p className="text-text-muted">
        {toMe
          ? t('budgetGoalsIous.ious.owesYou')
          : t('budgetGoalsIous.ious.youOwe')}
        {' · '}
        <span className={cn(line.daysOverdue > 0 && 'text-negative')}>
          {dueText(line)}
        </span>
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button
          kind="primary"
          onPress={() => {
            onFlow({ kind: 'repay', iou: oldest });
          }}
        >
          {toMe
            ? t('budgetGoalsIous.ious.gotIt')
            : t('budgetGoalsIous.ious.payBack')}
        </Button>
        {offered === undefined || !line.writeOffOffered ? null : (
          <Button
            kind="plain"
            onPress={() => {
              onFlow({ kind: 'writeoff', iou: offered });
            }}
          >
            {t('budgetGoalsIous.ious.writeOff')}
          </Button>
        )}
      </div>
    </div>
  );
}

/** Lending and borrowing add to what is owed; a payment takes from it. */
const taken = (amount: Money): Money =>
  money(-amount.amountMinor, amount.currency);

/** The entry that made an IOU, its payments, and what is left of it. */
function IouBlock({
  iou,
  columns,
  onFlow,
}: {
  iou: IouView;
  columns: readonly RowColumn[];
  onFlow: (flow: IouFlow) => void;
}) {
  const queryClient = useQueryClient();
  const remove = useMutation({
    mutationFn: reverseTransaction,
    onSuccess: () => {
      for (const queryKey of iouQueryKeys)
        void queryClient.invalidateQueries({ queryKey });
    },
  });
  const toMe = iou.direction === 'owed-to-me';
  const kind = toMe
    ? t('budgetGoalsIous.ious.lentKind')
    : t('budgetGoalsIous.ious.borrowedKind');
  const payments = iou.settlements.filter((s) => !s.undone);
  const named = (what: string, amount: Money, on: IouView['recordedOn']) => ({
    kind: what,
    amount: formatMoney(amount, 'symbol', locale),
    date: formatDay(on, locale),
  });
  const day = (date: IouView['recordedOn']) => (
    <span className="text-text-muted">{formatTerminalDate(date, locale)}</span>
  );
  return (
    <section
      aria-label={[kind, formatDay(iou.recordedOn, locale)].join(' ')}
      className="border-t-2 first:border-t-0"
    >
      <Row
        columns={columns}
        cells={[
          day(iou.recordedOn),
          <span key="k" className="font-ui">
            {kind}{' '}
            <span
              className={
                iou.overdue && !iou.settled
                  ? 'text-negative'
                  : 'text-text-muted'
              }
            >
              {iou.settled ? t('budgetGoalsIous.ious.settled') : dueText(iou)}
            </span>
          </span>,
          <span key="m" className="flex justify-end">
            <MenuButton
              variant="icon"
              icon={IconMore2Line}
              label={t(
                'budgetGoalsIous.ious.actionsOf',
                named(kind, iou.amount, iou.recordedOn),
              )}
              title={iou.person}
            >
              {iou.settled ? null : (
                <MenuItem
                  id="due"
                  label={t('budgetGoalsIous.ious.menu.due')}
                  onAction={() => {
                    onFlow({ kind: 'due', iou });
                  }}
                />
              )}
              {iou.settled || !toMe ? null : (
                <MenuItem
                  id="writeoff"
                  label={t('budgetGoalsIous.ious.menu.writeOff')}
                  onAction={() => {
                    onFlow({ kind: 'writeoff', iou });
                  }}
                />
              )}
              <MenuItem
                id="delete"
                label={t('budgetGoalsIous.ious.menu.delete')}
                onAction={() => {
                  onFlow({ kind: 'delete', iou });
                }}
              />
            </MenuButton>
          </span>,
          <Amount key="a" amount={iou.amount} className="block text-right" />,
        ]}
      />
      {payments.map((s) => {
        const what = kindLabel(s, iou);
        return (
          <Row
            key={s.id}
            columns={columns}
            cells={[
              day(s.on),
              <span key="k" className="font-ui">
                {what}
              </span>,
              <span key="x" className="flex justify-end">
                <Button
                  kind="danger"
                  aria-label={t(
                    'budgetGoalsIous.ious.deletePayment',
                    named(what, s.amount, s.on),
                  )}
                  isDisabled={remove.isPending}
                  onPress={() => {
                    remove.mutate(s.transactionId);
                  }}
                >
                  {t('budgetGoalsIous.ious.delete')}
                </Button>
              </span>,
              <Amount
                key="a"
                amount={taken(s.amount)}
                className="block text-right"
              />,
            ]}
          />
        );
      })}
      {iou.settled || payments.length === 0 ? null : (
        <Row
          columns={columns}
          cells={[
            null,
            <span key="k" className="font-ui text-text-muted">
              {t('budgetGoalsIous.ious.stillOwed')}
            </span>,
            null,
            <Amount
              key="a"
              amount={iou.outstanding}
              className="block text-right font-semibold"
            />,
          ]}
        />
      )}
      <div className="px-pad">
        <FormMessage
          message={remove.isError ? errorMessage(remove.error) : null}
        />
      </div>
    </section>
  );
}
