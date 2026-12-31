import { chars } from '@/components/row-columns';
import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { BillView, LocalDate, Money } from '@allotr/shared';
import { Amount } from '@/components/amount';
import { SkeletonTile } from '@/components/bars';
import { Button, inRowClass, Tag } from '@/components/buttons';
import { FormMessage } from '@/components/form-message';
import { Split, Stack, Tile } from '@/components/layout';
import { OverlayScrollbar } from '@/components/overlay-scrollbar';
import { Row } from '@/components/row';
import type { RowColumn } from '@/components/row-columns';
import { CategoryIcon, EmptyState } from '@/components/states';
import { useFrameWidth } from '@/components/use-frame-width';
import { Timeline } from '@/charts/timeline';
import { IconAddLine, IconBillLine } from '@/generated/icons';
import { useBillLink } from '@/features/bill-match/use-bill-link';
import { formatDay, formatTerminalDate } from '@/features/today/format';
import {
  formatDateWithYear,
  scheduleWords,
} from '@/features/settings/schedule-words';
import { categoryStyles, seriesNumber } from '@/lib/category-style';
import { formatMoney, formatMoneyShort } from '@/lib/format-money';
import { accountsQuery, categoriesQuery, todayQuery } from '@/lib/ledger';
import { errorMessage } from '@/lib/problem';
import {
  billMatchesQuery,
  billQueryKeys,
  billsQuery,
  payBill,
  skipBill,
  unpayBill,
  unskipBill,
} from '@/lib/settings';
import { t } from '@/messages/t';
import { openNewForm } from '@/shell/command/store.ts';
import { BillDetail, whenText } from './bill-detail.tsx';
import { BillPaySheet } from './bill-pay-sheet.tsx';
import { BillSheet } from './bill-sheet.tsx';
import {
  billsView,
  cycleDayDate,
  dueStatus,
  type DueItem,
} from './bills-model.ts';
import { moneyTrack, textTrack } from './columns.ts';
import { RecurringTile } from './recurring-tile.tsx';

const locale = 'en';

/** A line of any of the lists: a due date, or a bill with none this cycle. */
type Line = Readonly<{
  /** What opens: a due date by its own id, else the bill's. */
  id: string;
  billId: string;
  name: string;
  when: string;
  late: boolean;
  amount: Money;
  due: DueItem | undefined;
}>;

const nameOf = (item: DueItem) =>
  item.name === '' ? t('budgetBills.timeline.unknown') : item.name;

// A bill with no due date this cycle says when the next one is.
const billLine = (bill: BillView, today: LocalDate): Line => ({
  id: bill.id,
  billId: bill.id,
  name: bill.name,
  when:
    bill.active && bill.nextDueOn !== null
      ? formatDateWithYear(bill.nextDueOn, today)
      : '',
  late: false,
  amount: bill.amount,
  due: undefined,
});

// Budget · bills (docs/ui.md §6): what is still to pay, what was paid, the
// cycle's timeline and one bill. Figures are the server's (`reservedBills`,
// `allocation.paidBills`).
export function BillsTab() {
  const queryClient = useQueryClient();
  const today = useQuery(todayQuery);
  const bills = useQuery(billsQuery);
  const accounts = useQuery(accountsQuery);
  const categories = useQuery(categoriesQuery);
  const [editing, setEditing] = useState<BillView | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  // The due date whose pay sheet is open.
  const [more, setMore] = useState<{ item: DueItem; adding: boolean } | null>(
    null,
  );
  const matches = useQuery(billMatchesQuery).data?.matches ?? [];
  const link = useBillLink();
  const width = useFrameWidth();
  const wide = width >= 1000;
  // Narrower, a second button would cut the names; the sheet has skip.
  const rowSkips = width >= 600;
  // One action at a time on a due date: pay or skip it, or take either back.
  const act = useMutation({
    mutationFn: ({ item, kind }: { item: DueItem; kind: 'pay' | 'skip' }) => {
      if (kind === 'skip') {
        return item.skippedOn === null
          ? skipBill(item.billId, item.dueOn)
          : unskipBill(item.billId, item.dueOn);
      }
      return item.paidOn === null
        ? payBill(item.billId, { dueOn: item.dueOn, paid: item.amount })
        : unpayBill(item.billId, item.dueOn);
    },
    onSuccess: async () => {
      if (!wide) setPicked(null);
      await Promise.all(
        [...billQueryKeys, ['transactions']].map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      );
    },
  });

  if (today.isError || bills.isError) {
    return (
      <Stack className="min-h-full">
        <Tile title={t('budgetBills.waiting.title')}>
          <div role="alert" className="flex items-center gap-2">
            <span className="text-negative">{t('budgetBills.failed')}</span>
            <Button
              onPress={() => {
                void today.refetch();
                void bills.refetch();
              }}
            >
              {t('budgetBills.retry')}
            </Button>
          </div>
        </Tile>
      </Stack>
    );
  }
  if (today.data === undefined || bills.data === undefined) {
    return (
      <Split
        fill
        list={<SkeletonTile rows={6} />}
        detail={<SkeletonTile rows={4} />}
      />
    );
  }

  const day = today.data.today;
  const opened = today.data.cycle.openedOn;
  const view = billsView(
    today.data,
    bills.data.bills,
    {
      payday: t('budgetBills.timeline.payday'),
      unknown: t('budgetBills.timeline.unknown'),
    },
    (amount) => formatMoneyShort(amount, locale),
  );
  const dueLine = (item: DueItem): Line => {
    const late =
      item.paidOn === null &&
      item.skippedOn === null &&
      dueStatus(item.dueOn, day).state === 'late';
    return {
      id: item.id,
      billId: item.billId,
      name: nameOf(item),
      when: late
        ? whenText(item.dueOn, day)
        : formatTerminalDate(item.dueOn, locale),
      late,
      amount: item.amount,
      due: item,
    };
  };
  const waiting = view.upcoming.map(dueLine);
  const paid = view.paid.map(dueLine);
  const skipped = view.skipped.map(dueLine);
  const later = view.later.map((bill) => billLine(bill, day));
  const paused = view.paused.map((bill) => billLine(bill, day));
  const all = [...waiting, ...paid, ...skipped, ...later, ...paused];

  const billOf = (id: string) => bills.data.bills.find((b) => b.id === id);
  // Beside the list one bill is always open; a sheet opens on a tap.
  const open =
    all.find((line) => line.id === picked) ??
    // Paused or resumed: the same bill, in another list.
    all.find((line) => line.billId === picked?.split(':')[0]) ??
    (wide ? all[0] : undefined);
  const openBill = open === undefined ? undefined : billOf(open.billId);
  const busyId = act.isPending ? act.variables.item.id : null;

  const styles = categoryStyles(categories.data?.categories ?? []);
  const accountName = new Map(
    (accounts.data?.accounts ?? []).map((a) => [a.id, a.name]),
  );
  // Date, icon, name with its account, days to go, amount, action. Every
  // list on the tab shares the tracks, so the columns run through.
  const columns: readonly RowColumn[] = [
    { width: textTrack(all.map((line) => line.when)) },
    { width: 'calc(var(--u) * 2)' },
    { width: 'minmax(0, 1fr)' },
    { width: chars(6), from: 'medium' },
    { width: moneyTrack(all.map((line) => line.amount)) },
    // A late due date has room for skip beside pay.
    {
      width:
        rowSkips && waiting.some((line) => line.late) ? chars(12) : chars(6),
    },
  ];

  const list = (lines: readonly Line[]) => (
    <ul>
      {lines.map((line) => {
        const bill = billOf(line.billId);
        const style =
          bill?.categoryId == null ? undefined : styles.get(bill.categoryId);
        const { due } = line;
        const unpaid = due?.paidOn === null && due.skippedOn === null;
        const match = unpaid
          ? matches.find(
              (m) => m.billId === due.billId && m.dueOn === due.dueOn,
            )
          : undefined;
        const logged =
          match === undefined
            ? undefined
            : formatDay(match.entry.occurredOn, locale);
        const select =
          bill === undefined
            ? undefined
            : () => {
                setPicked(line.id);
              };
        return (
          <li key={line.id}>
            <Row
              columns={columns}
              selected={wide && open?.id === line.id}
              {...(select === undefined ? {} : { onRowClick: select })}
              cells={[
                <span
                  key="w"
                  className={line.late ? 'text-negative' : 'text-text-muted'}
                >
                  {line.when}
                </span>,
                style?.icon == null ? (
                  <IconBillLine key="i" className="size-4 text-text-muted" />
                ) : (
                  <CategoryIcon
                    key="i"
                    name={style.icon}
                    color={seriesNumber(style.colour)}
                  />
                ),
                <BillName
                  key="n"
                  name={line.name}
                  partPaid={unpaid && due.partPaid !== null}
                  schedule={
                    bill === undefined ? '' : scheduleWords(bill.schedule)
                  }
                  account={
                    bill === undefined
                      ? ''
                      : (accountName.get(bill.accountId) ?? '')
                  }
                  pressed={open?.id === line.id}
                  onPress={select}
                  logged={logged}
                />,
                unpaid && !line.late ? (
                  <span key="d" className="text-text-muted">
                    {whenText(due.dueOn, day)}
                  </span>
                ) : null,
                <Amount
                  key="a"
                  amount={line.amount}
                  className="block text-right"
                />,
                <span key="x" className="flex justify-end">
                  {due === undefined || bill === undefined ? null : unpaid ? (
                    <>
                      {line.late && rowSkips && due.partPaid === null ? (
                        <Button
                          kind="plain"
                          className={inRowClass}
                          aria-label={t('budgetBills.skipOf', {
                            name: line.name,
                          })}
                          isDisabled={busyId === line.id}
                          onPress={() => {
                            act.mutate({ item: due, kind: 'skip' });
                          }}
                        >
                          {t('budgetBills.skip')}
                        </Button>
                      ) : null}
                      {match === undefined || logged === undefined ? (
                        <Button
                          kind="plain"
                          className={inRowClass}
                          aria-label={t('budgetBills.payOf', {
                            name: line.name,
                          })}
                          isDisabled={busyId === line.id}
                          onPress={() => {
                            act.mutate({ item: due, kind: 'pay' });
                          }}
                        >
                          {t('budgetBills.pay')}
                        </Button>
                      ) : (
                        // Paying would record it a second time.
                        <Button
                          kind="plain"
                          className={inRowClass}
                          aria-label={t('billMatch.linkOf', {
                            name: line.name,
                            date: logged,
                          })}
                          isDisabled={link.isPending}
                          onPress={() => {
                            link.mutate({
                              kind: 'link',
                              billId: match.billId,
                              dueOn: match.dueOn,
                              entryId: match.entry.id,
                            });
                          }}
                        >
                          {t('billMatch.link')}
                        </Button>
                      )}
                    </>
                  ) : due.skippedOn === null ? (
                    <Tag tone="positive">{t('budgetBills.paid.tag')}</Tag>
                  ) : (
                    <Tag tone="muted">{t('budgetBills.skipped.tag')}</Tag>
                  )}
                </span>,
              ]}
            />
          </li>
        );
      })}
    </ul>
  );

  const waitingTile = (
    <Tile
      primary
      title={t('budgetBills.waiting.title')}
      subtitle={
        waiting.length === 0
          ? undefined
          : t('budgetBills.waiting.held', {
              amount: formatMoney(today.data.reservedBills, 'symbol', locale),
            })
      }
      bodyClassName="px-0"
      actions={
        <Button
          icon={IconAddLine}
          aria-label={t('billForm.addLabel')}
          onPress={() => {
            openNewForm('bill');
          }}
        >
          {t('billForm.add')}
        </Button>
      }
    >
      {act.isError ? (
        <div className="px-pad">
          <FormMessage
            message={t(
              act.variables.kind === 'pay'
                ? 'budgetBills.payFailed'
                : 'budgetBills.skipFailed',
              {
                name: nameOf(act.variables.item),
                reason: errorMessage(act.error),
              },
            )}
          />
        </div>
      ) : null}
      {link.isError ? (
        <div className="px-pad">
          <FormMessage message={errorMessage(link.error)} />
        </div>
      ) : null}
      {all.length === 0 ? (
        <EmptyState
          title={t('budgetBills.none')}
          hint={t('budgetBills.noneHint')}
        />
      ) : waiting.length === 0 ? (
        <p className="px-pad font-ui text-text-muted">
          {t('budgetBills.waiting.empty')}
        </p>
      ) : (
        list(waiting)
      )}
    </Tile>
  );
  const others = (
    [
      [
        t('budgetBills.paid.title'),
        formatMoney(today.data.allocation.paidBills, 'symbol', locale),
        paid,
      ],
      [t('budgetBills.skipped.title'), t('budgetBills.skipped.note'), skipped],
      [t('budgetBills.later.title'), undefined, later],
      [t('budgetBills.paused.title'), t('budgetBills.paused.note'), paused],
    ] as const
  ).map(([title, subtitle, lines]) =>
    lines.length === 0 ? null : (
      <Tile key={title} title={title} subtitle={subtitle} bodyClassName="px-0">
        {list(lines)}
      </Tile>
    ),
  );
  // Money coming in and moving: not bills, and never held back.
  const repeatingTile = <RecurringTile today={day} />;
  const timeline =
    all.length === 0 ? null : (
      <Tile
        title={t('budgetBills.timeline.title')}
        subtitle={t('budgetBills.timeline.subtitle', {
          from: formatTerminalDate(opened, locale),
          to: formatTerminalDate(today.data.cycleEnd, locale),
        })}
      >
        <Timeline
          days={view.timeline.days}
          today={view.timeline.today}
          events={view.timeline.events}
          dayLabel={(d) => formatTerminalDate(cycleDayDate(opened, d), locale)}
          label={t('budgetBills.timeline.label')}
        />
      </Tile>
    );
  const detail =
    open === undefined || openBill === undefined ? null : (
      <BillDetail
        key={open.id}
        bill={openBill}
        bills={bills.data.bills}
        due={open.due}
        today={day}
        sheet={!wide}
        paying={busyId === open.id}
        onPay={(item) => {
          act.mutate({ item, kind: 'pay' });
        }}
        onUndo={(item) => {
          act.mutate({ item, kind: 'pay' });
        }}
        onSkip={(item) => {
          act.mutate({ item, kind: 'skip' });
        }}
        onLinked={() => {
          if (!wide) setPicked(null);
        }}
        onPayMore={(item, adding) => {
          if (!wide) setPicked(null);
          setMore({ item, adding });
        }}
        onEdit={() => {
          if (!wide) setPicked(null);
          setEditing(openBill);
        }}
        onClose={() => {
          setPicked(null);
        }}
      />
    );
  return (
    <>
      {wide ? (
        <div className="flex h-full flex-col gap-1">
          {timeline}
          {detail === null ? (
            <Stack className="flex-1">
              {waitingTile}
              {others}
              {repeatingTile}
            </Stack>
          ) : (
            <Split
              fill
              // Short windows scroll the page rather than squeeze the list.
              className="min-h-80 wide:h-auto wide:flex-1"
              list={
                <OverlayScrollbar
                  label={t('budgetBills.listScroll')}
                  className="flex-1"
                >
                  <Stack className="min-h-full">
                    {waitingTile}
                    {others}
                    {repeatingTile}
                  </Stack>
                </OverlayScrollbar>
              }
              detail={detail}
            />
          )}
        </div>
      ) : (
        <Stack className="min-h-full">
          {waitingTile}
          {timeline}
          {others}
          {repeatingTile}
        </Stack>
      )}
      {wide ? null : detail}
      {more === null ? null : (
        <BillPaySheet
          due={more.item}
          others={view.upcoming.filter(
            (item) =>
              item.id !== more.item.id &&
              item.accountId === more.item.accountId,
          )}
          adding={more.adding}
          onPaid={() => {
            setMore(null);
          }}
          onClose={() => {
            setMore(null);
          }}
        />
      )}
      {editing === null ? null : (
        <BillSheet
          bill={editing}
          onClose={() => {
            setEditing(null);
          }}
        />
      )}
    </>
  );
}

/** The name opens the bill for the keyboard; the row does for a pointer. */
function BillName({
  name,
  schedule,
  account,
  pressed,
  onPress,
  logged,
  partPaid,
}: {
  name: string;
  /** Parts have paid toward it; the amount beside is what is left. */
  partPaid: boolean;
  /** The day of a logged expense that looks like this due date's payment. */
  logged: string | undefined;
  /** How often it falls due. */
  schedule: string;
  account: string;
  pressed: boolean;
  onPress: (() => void) | undefined;
}) {
  const text: ReactNode = (
    <>
      {/* The schedule gives way first, then the name; `part paid` never. */}
      {/* Apart by a gap, not spaces: `nowrap` would drop a leading one. */}
      <span className="flex min-w-0 gap-2">
        <span className="min-w-0 truncate">{name}</span>
        {partPaid ? (
          <span className="shrink-0 whitespace-nowrap text-warning">
            {t('budgetBills.part.tag')}
          </span>
        ) : null}
        {/* A phone's row has room for the name only; the detail says both. */}
        {logged === undefined ? (
          <span className="min-w-0 shrink-999 truncate text-text-muted compact:hidden">
            {schedule} · {account}
          </span>
        ) : null}
      </span>
      {/* The name gives way, the question does not. */}
      {logged === undefined ? null : (
        <span className="shrink-0 text-warning">
          <span className="compact:hidden">
            {t('billMatch.loggedOn', { date: logged })}
          </span>
          {/* A phone has room for a mark only; the button says link. */}
          <span className="hidden compact:inline">?</span>
        </span>
      )}
    </>
  );
  return onPress === undefined ? (
    <span className="flex min-w-0 gap-2 font-ui">{text}</span>
  ) : (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onPress}
      className="flex h-hit w-full min-w-0 items-center gap-2 text-left font-ui"
    >
      {text}
    </button>
  );
}
