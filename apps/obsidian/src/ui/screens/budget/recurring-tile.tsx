import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { LocalDate, RecurringView } from '@allotr/shared';
import { Amount } from '@/components/amount';
import { Button } from '@/components/buttons';
import { Tile } from '@/components/layout';
import { Row } from '@/components/row';
import type { RowColumn } from '@/components/row-columns';
import {
  formatDateWithYear,
  scheduleWords,
} from '@/features/settings/schedule-words';
import {
  IconAddLine,
  IconExchangeLine,
  IconMoneyDollarCircleLine,
} from '@/generated/icons';
import { accountsQuery, categoriesQuery } from '@/lib/ledger';
import { recurringQuery } from '@/lib/settings';
import { t } from '@/messages/t';
import { moneyTrack, textTrack } from './columns.ts';
import { recurringName } from './recurring-model.ts';
import { RecurringSheet } from './recurring-sheet.tsx';

/**
 * Repeating income and transfers on Budget › bills: when the next one is,
 * what it is and how it is handled. A row opens its sheet.
 */
export function RecurringTile({ today }: { today: LocalDate }) {
  const list = useQuery(recurringQuery);
  const accounts = useQuery(accountsQuery).data?.accounts ?? [];
  const categories = useQuery(categoriesQuery).data?.categories ?? [];
  // The id being edited, or a new one.
  const [open, setOpen] = useState<string | null>(null);
  const items = list.data?.recurring ?? [];
  const editing = items.find((r) => r.id === open);

  const dateOf = (item: RecurringView) => {
    const date = item.open[0]?.dueOn ?? item.nextDueOn;
    return date === null ? '' : formatDateWithYear(date, today);
  };
  const blockedText = {
    account_archived: 'recurring.blockedArchived',
    paycheck: 'recurring.blockedPaycheck',
    currencies: 'recurring.blockedCurrencies',
  } as const;
  const tagOf = (item: RecurringView) =>
    item.blocked === null
      ? t(`recurring.modeTag.${item.mode}`)
      : t(blockedText[item.blocked]);
  const columns: readonly RowColumn[] = [
    { width: textTrack(items.map(dateOf)) },
    { width: 'calc(var(--u) * 2)' },
    { width: 'minmax(0, 1fr)' },
    { width: textTrack(items.map(tagOf)), from: 'medium' },
    { width: moneyTrack(items.map((item) => item.amount)) },
  ];

  return (
    <Tile
      title={t('recurring.title')}
      bodyClassName="px-0"
      actions={
        <Button
          icon={IconAddLine}
          aria-label={t('recurring.addLabel')}
          onPress={() => {
            setOpen('new');
          }}
        >
          {t('recurring.add')}
        </Button>
      }
    >
      {list.isError ? (
        <p role="alert" className="px-pad text-negative">
          {t('budgetBills.failed')}
        </p>
      ) : items.length === 0 ? (
        <p className="px-pad font-ui text-text-muted">{t('recurring.none')}</p>
      ) : (
        <ul>
          {items.map((item) => {
            const name = recurringName(item, accounts, categories);
            const edit = () => {
              setOpen(item.id);
            };
            const Icon =
              item.kind === 'transfer'
                ? IconExchangeLine
                : IconMoneyDollarCircleLine;
            return (
              <li key={item.id}>
                <Row
                  columns={columns}
                  onRowClick={edit}
                  cells={[
                    <span key="w" className="text-text-muted">
                      {dateOf(item)}
                    </span>,
                    <Icon key="i" className="size-4 text-text-muted" />,
                    <button
                      key="n"
                      type="button"
                      onClick={edit}
                      className="flex h-hit w-full min-w-0 items-center gap-2 text-left font-ui"
                    >
                      <span className="min-w-0 truncate">
                        {name}
                        <span className="text-text-muted compact:hidden">
                          {' '}
                          {scheduleWords(item.schedule)}
                        </span>
                      </span>
                    </button>,
                    <span
                      key="m"
                      className={
                        item.blocked === null
                          ? 'text-text-muted'
                          : 'text-warning'
                      }
                    >
                      {tagOf(item)}
                    </span>,
                    <Amount
                      key="a"
                      amount={item.amount}
                      className="block text-right"
                    />,
                  ]}
                />
              </li>
            );
          })}
        </ul>
      )}
      {open === 'new' ? (
        <RecurringSheet
          onClose={() => {
            setOpen(null);
          }}
        />
      ) : null}
      {editing === undefined ? null : (
        <RecurringSheet
          key={editing.id}
          item={editing}
          onClose={() => {
            setOpen(null);
          }}
        />
      )}
    </Tile>
  );
}
