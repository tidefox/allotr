import {
  daysBetween,
  type LocalDate,
  type Money,
  type RecurringView,
} from '@allotr/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { useState, type ComponentType } from 'react';
import { SkeletonTile } from '@/components/bars';
import { Button, inRowClass, type TagTone } from '@/components/buttons';
import { Tile } from '@/components/layout';
import { MenuButton, MenuItem } from '@/components/menu';
import { Row } from '@/components/row';
import type { RowColumn } from '@/components/row-columns';
import { useFrameWidth } from '@/components/use-frame-width';
import {
  IconArrowDownSLine,
  IconArrowRightSLine,
  IconBillLine,
  IconCalendarCheckLine,
  IconExchangeLine,
  IconHandCoinLine,
  IconMoneyDollarCircleLine,
  IconMore2Line,
  type IconProps,
} from '@/generated/icons';
import { useDevicePref } from '@/lib/device-prefs';
import { formatMoney } from '@/lib/format-money';
import { todayQuery } from '@/lib/ledger';
import { formatDay } from '@/features/today/format';
import { errorMessage } from '@/lib/problem';
import { recurringQuery } from '@/lib/settings';
import { markRead, remindersQuery } from '@/lib/reminders';
import { cn } from '@/lib/utils';
import { t } from '@/messages/t';
import { openBudgetSheet } from '@/screens/budget/sheets/store';
import {
  RecurringLogSheet,
  useRecurringAct,
  useRecurringName,
  type RecurringAct,
} from './recurring-attention.tsx';
import { TileFailed } from './tile-failed.tsx';
import {
  attentionFolded,
  attentionItems,
  type AttentionItem,
} from './needs-attention-model.ts';

const locale = 'en';
const WEEKLY_REVIEW = '#weekly-review';

const columns: readonly RowColumn[] = [
  { width: 'calc(var(--u) * 2)' },
  { width: 'minmax(0, 1fr)' },
  { width: 'max-content' },
  { width: 'calc(var(--u) * 8)' },
  { width: 'calc(var(--u) * 3)' },
];

type Presented = Readonly<{
  icon: ComponentType<IconProps>;
  tag: string;
  tone: TagTone;
  text: string;
  /** The whole sentence, where `text` is a shorter form of it. */
  full?: string;
  amount: Money | null;
  action: string;
  /** The same as a menu item, which starts with a capital. */
  menu?: string;
  href: string;
}>;

function present(
  item: AttentionItem,
  today: LocalDate,
  nameOf: (item: RecurringView) => string,
): Presented {
  switch (item.kind) {
    case 'recurring': {
      const late = daysBetween(item.dueOn, today);
      return {
        // Short, as the tile is narrow and the name matters more; the day
        // is in the link button's name.
        tag:
          item.match !== null
            ? t('recurring.loggedShort')
            : late > 0
              ? t('recurring.tagLate', { days: late })
              : t('recurring.tag'),
        tone: late > 0 && item.match === null ? 'negative' : 'warning',
        icon:
          item.item.kind === 'transfer'
            ? IconExchangeLine
            : IconMoneyDollarCircleLine,
        text: nameOf(item.item),
        amount: item.item.amount,
        action:
          item.match === null ? t('recurring.log') : t('recurring.useEntry'),
        href: '/budget/bills',
      };
    }
    case 'payday-overdue':
      return {
        tag: t('dashboardTiles.needsAttention.tagPayday'),
        tone: 'warning',
        icon: IconMoneyDollarCircleLine,
        text: t('dashboardTiles.needsAttention.payday'),
        amount: null,
        action: t('dashboardTiles.needsAttention.actionPayday'),
        menu: t('dashboardTiles.needsAttention.menuPayday'),
        href: '/settings/money',
      };
    case 'bill-due': {
      const late = daysBetween(item.dueOn, today);
      return {
        tag:
          late > 0
            ? t('dashboardTiles.needsAttention.tagLate', { days: late })
            : t('dashboardTiles.needsAttention.tagToday'),
        tone: late > 0 ? 'negative' : 'warning',
        icon: IconBillLine,
        text: item.name,
        amount: item.amount,
        action: t('dashboardTiles.needsAttention.actionBill'),
        menu: t('dashboardTiles.needsAttention.menuBill'),
        href: '/budget/bills',
      };
    }
    case 'missing-rate':
      return {
        tag: t('dashboardTiles.needsAttention.tagRate'),
        tone: 'muted',
        icon: IconExchangeLine,
        text: t('dashboardTiles.needsAttention.missingRate', {
          currency: item.currency,
        }),
        amount: null,
        action: t('dashboardTiles.needsAttention.actionRate'),
        menu: t('dashboardTiles.needsAttention.menuRate'),
        href: '/settings/money',
      };
    case 'reminder':
      return {
        tag:
          item.reminderKind === 'weekly_review'
            ? t('dashboardTiles.needsAttention.tagReview')
            : t('dashboardTiles.needsAttention.tagIou'),
        tone: 'muted',
        icon:
          item.reminderKind === 'weekly_review'
            ? IconCalendarCheckLine
            : IconHandCoinLine,
        ...(item.reminderKind === 'weekly_review'
          ? {
              text: t('dashboardTiles.needsAttention.weekReview'),
              full: item.body,
            }
          : { text: item.body }),
        amount: null,
        action: t('dashboardTiles.needsAttention.actionOpen'),
        menu: t('dashboardTiles.needsAttention.menuOpen'),
        // The weekly review is a sheet, not a page.
        href: item.reminderKind === 'weekly_review' ? WEEKLY_REVIEW : item.url,
      };
  }
}

// "Needs attention" (docs/ui.md §6): a tag, the text, an action and a ⋮ menu
// per item, from today's figures and the unread reminders. With nothing to
// show it renders nothing. A fold toggle in the title bar keeps only the
// bar (the count and the most urgent item); folded by default under 600 px,
// and the choice is remembered on this device.
export function NeedsAttentionTile({
  fill = false,
}: {
  /** Shrink to the room there is and scroll inside it. */
  fill?: boolean;
}) {
  const today = useQuery(todayQuery);
  const reminders = useQuery(remindersQuery);
  const recurring = useQuery(recurringQuery);
  const nameOf = useRecurringName();
  const act = useRecurringAct();
  // The due date being logged with another amount or day.
  const [changing, setChanging] = useState<Extract<
    AttentionItem,
    { kind: 'recurring' }
  > | null>(null);
  const router = useRouter();
  const [fold, setFold] = useDevicePref('attention');
  const width = useFrameWidth();
  const queryClient = useQueryClient();
  const read = useMutation({
    mutationFn: (id: string) => markRead([id]),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['reminders'] }),
  });
  const readAll = useMutation({
    mutationFn: () => markRead(undefined),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['reminders'] }),
  });
  const title = t('dashboardTiles.needsAttention.title');

  if (today.isError || reminders.isError || recurring.isError) {
    return (
      <Tile title={title}>
        <TileFailed
          retry={() => {
            void today.refetch();
            void reminders.refetch();
            void recurring.refetch();
          }}
        />
      </Tile>
    );
  }
  if (
    today.data === undefined ||
    reminders.data === undefined ||
    recurring.data === undefined
  ) {
    return <SkeletonTile />;
  }

  const items = attentionItems(
    today.data,
    reminders.data.reminders,
    recurring.data.recurring,
  );
  const first = items[0];
  if (first === undefined) return null;
  const folded = attentionFolded(fold, width);
  const go = (href: string) => {
    if (href === WEEKLY_REVIEW) openBudgetSheet('weekly-review');
    else void router.navigate({ href });
  };
  const lead = present(first, today.data.today, nameOf);
  const matched = (
    item: Extract<AttentionItem, { kind: 'recurring' }>,
  ): RecurringAct => ({
    kind: 'log',
    id: item.item.id,
    dueOn: item.dueOn,
    body: item.match === null ? {} : { transactionId: item.match.id },
  });
  const skipOf = (item: Extract<AttentionItem, { kind: 'recurring' }>) =>
    ({ kind: 'skip', id: item.item.id, dueOn: item.dueOn }) as const;
  const toggle = (
    <button
      type="button"
      aria-label={t('dashboardTiles.needsAttention.toggle')}
      aria-expanded={!folded}
      onClick={() => {
        setFold(folded ? 'open' : 'folded');
      }}
      className="press flex size-hit items-center justify-center text-text-muted"
    >
      {folded ? (
        <IconArrowRightSLine className="size-4" />
      ) : (
        <IconArrowDownSLine className="size-4" />
      )}
    </button>
  );

  return (
    <Tile
      title={title}
      subtitle={
        folded
          ? t('dashboardTiles.needsAttention.folded', {
              count: items.length,
              tag: lead.tag,
              text: lead.text,
            })
          : String(items.length)
      }
      folded={folded}
      actions={
        <>
          {!folded && items.some((item) => item.kind === 'reminder') ? (
            <Button
              isDisabled={readAll.isPending}
              onPress={() => {
                readAll.mutate();
              }}
            >
              {t('dashboardTiles.needsAttention.markAllRead')}
            </Button>
          ) : null}
          {toggle}
        </>
      }
      bodyClassName="px-0"
      {...(fill && !folded ? { scroll: title, className: 'shrink' } : {})}
    >
      <div>
        {act.isError ? (
          <p role="alert" className="px-pad text-negative">
            {t('recurring.failed', { reason: errorMessage(act.error) })}
          </p>
        ) : null}
        {items.map((item) => {
          const view = present(item, today.data.today, nameOf);
          const due = formatDay(
            item.kind === 'recurring' ? item.dueOn : today.data.today,
            locale,
          );
          return (
            <Row
              key={item.id}
              columns={columns}
              cells={[
                <view.icon
                  key="icon"
                  className={cn(
                    'size-4',
                    view.tone === 'negative'
                      ? 'text-negative'
                      : view.tone === 'warning'
                        ? 'text-warning'
                        : 'text-text-muted',
                  )}
                />,
                // A long name gives way, the tag never does.
                <span key="text" className="flex min-w-0 gap-2">
                  <span
                    className="truncate font-ui"
                    title={view.full ?? view.text}
                  >
                    {view.text}
                  </span>
                  <span
                    className={cn(
                      'shrink-0',
                      view.tone === 'negative'
                        ? 'text-negative'
                        : 'text-text-muted',
                    )}
                  >
                    {view.tag}
                  </span>
                </span>,
                view.amount === null
                  ? null
                  : formatMoney(view.amount, 'symbol', locale),
                <Button
                  key="action"
                  aria-label={
                    item.kind !== 'recurring'
                      ? t('dashboardTiles.needsAttention.actionOn', {
                          action: view.action,
                          item: view.full ?? view.text,
                        })
                      : item.match === null
                        ? t('recurring.logOf', {
                            name: nameOf(item.item),
                            date: due,
                          })
                        : t('recurring.useEntryOf', {
                            name: nameOf(item.item),
                            date: due,
                            logged: formatDay(item.match.occurredOn, locale),
                          })
                  }
                  className={cn(inRowClass, 'w-full')}
                  isDisabled={
                    item.kind === 'recurring' &&
                    (act.isPending ||
                      (item.match === null &&
                        item.item.blocked === 'account_archived'))
                  }
                  onPress={() => {
                    if (item.kind === 'recurring') act.mutate(matched(item));
                    else go(view.href);
                  }}
                >
                  {view.action}
                </Button>,
                <MenuButton
                  key="more"
                  label={t('dashboardTiles.needsAttention.more')}
                  icon={IconMore2Line}
                  variant="icon"
                >
                  {item.kind === 'recurring' ? (
                    <>
                      <MenuItem
                        id="change"
                        label={
                          item.match === null
                            ? t('recurring.change')
                            : t('recurring.logAnyway')
                        }
                        disabled={item.item.blocked === 'account_archived'}
                        onAction={() => {
                          setChanging(item);
                        }}
                      />
                      <MenuItem
                        id="skip"
                        label={t('recurring.skip')}
                        onAction={() => {
                          act.mutate(skipOf(item));
                        }}
                      />
                      <MenuItem
                        id="open"
                        label={t('recurring.open')}
                        onAction={() => {
                          go(view.href);
                        }}
                      />
                    </>
                  ) : (
                    <MenuItem
                      id="open"
                      label={view.menu ?? view.action}
                      onAction={() => {
                        go(view.href);
                      }}
                    />
                  )}
                  {item.kind === 'reminder' ? (
                    <MenuItem
                      id="read"
                      label={t('dashboardTiles.needsAttention.markRead')}
                      onAction={() => {
                        read.mutate(item.reminderId);
                      }}
                    />
                  ) : null}
                </MenuButton>,
              ]}
            />
          );
        })}
      </div>
      {changing === null ? null : (
        <RecurringLogSheet
          item={changing.item}
          dueOn={changing.dueOn}
          name={nameOf(changing.item)}
          onClose={() => {
            setChanging(null);
          }}
        />
      )}
    </Tile>
  );
}
