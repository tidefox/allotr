import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import type { CalendarDayView, LocalDate } from '@allotr/shared';
import { Amount } from '@/components/amount';
import { SkeletonTile } from '@/components/bars';
import { ButtonLink } from '@/components/button-link';
import { Tile } from '@/components/layout';
import { Row } from '@/components/row';
import { chars } from '@/components/row-columns';
import { leadingBlanks } from '@/features/calendar/model';
import { formatLongDay, formatTerminalDate } from '@/features/today/format';
import {
  IconBillLine,
  IconHandCoinLine,
  IconMoneyDollarCircleLine,
} from '@/generated/icons';
import { calendarQuery, todayQuery } from '@/lib/ledger';
import { billsQuery } from '@/lib/settings';
import { cn } from '@/lib/utils';
import { t } from '@/messages/t';
import { formatMonth, weekdayNames } from '@/screens/reports/calendar-model';
import {
  calendarSpan,
  listRoom,
  marksOf,
  upcomingItems,
  type DayMark,
  type UpcomingKind,
} from './calendar-model.ts';
import { TileFailed } from './tile-failed.tsx';

const locale = 'en';
/** Marks a cell has room for beside its number. */
const MARKS = 3;

const columns = [
  { width: chars(6) },
  { width: 'calc(var(--u) * 2)' },
  { width: 'minmax(0,1fr)' },
  { width: 'auto' },
] as const;

const kindIcon: Record<UpcomingKind, ReactNode> = {
  bill: <IconBillLine className="size-4 text-warning" />,
  iou: <IconHandCoinLine className="size-4 text-series-2" />,
  payday: <IconMoneyDollarCircleLine className="size-4 text-success" />,
};

// The colours of the icons in the list below.
const markFill: Record<DayMark, string> = {
  payday: 'bg-success',
  late: 'bg-negative',
  bill: 'bg-warning',
  paid: 'bg-outline',
  iou: 'bg-series-2',
};

/**
 * This month with a cube for everything that is due, and under it what comes
 * next by name and amount (docs/ui.md §6). In a pane taller than that the
 * weeks share the room.
 */
export function CalendarTile() {
  const today = useQuery(todayQuery);
  const day = today.data?.today;
  const title = t('dashboardTiles.calendar.title');
  if (today.isError)
    return (
      <Tile title={title}>
        <TileFailed
          retry={() => {
            void today.refetch();
          }}
        />
      </Tile>
    );
  return day === undefined ? (
    <SkeletonTile rows={4} />
  ) : (
    <Month today={day} title={title} />
  );
}

function Month({ today, title }: { today: LocalDate; title: string }) {
  const { month, to } = calendarSpan(today);
  const calendar = useQuery(calendarQuery(month.from, to));
  const bills = useQuery(billsQuery);
  if (calendar.isError)
    return (
      <Tile title={title}>
        <TileFailed
          retry={() => {
            void calendar.refetch();
          }}
        />
      </Tile>
    );
  if (calendar.data === undefined) return <SkeletonTile rows={4} />;

  const items = upcomingItems(calendar.data, bills.data?.bills ?? [], today, {
    payday: t('dashboardTiles.calendar.payday'),
    bill: t('dashboardTiles.calendar.bill'),
  });
  const days = calendar.data.days.filter((d) => d.date <= month.to);
  const blanks = leadingBlanks(month.from);
  const weeks = Math.ceil((blanks + days.length) / 7);
  const room = listRoom(weeks);
  // The line that says how many more there are takes the place of one.
  const shown = items.length <= room ? items : items.slice(0, room - 1);

  return (
    <Tile
      title={title}
      subtitle={formatMonth(month.month, locale).toLocaleLowerCase(locale)}
      actions={
        <ButtonLink to="/reports/$sub" params={{ sub: 'calendar' }}>
          {t('dashboardTiles.calendar.open')}
        </ButtonLink>
      }
      bodyClassName="flex flex-col px-0"
    >
      <div aria-hidden="true" className="grid grid-cols-7 gap-x-1 px-pad">
        {weekdayNames(locale).map((name) => (
          <span key={name} className="truncate px-1 text-text-muted">
            {name.toLocaleLowerCase(locale)}
          </span>
        ))}
      </div>
      <ul className="grid flex-1 auto-rows-[minmax(var(--h-row),1fr)] grid-cols-7 gap-1 px-pad">
        {days.map((d, index) => (
          <li
            key={d.date}
            className="flex"
            style={index === 0 ? { gridColumnStart: blanks + 1 } : undefined}
          >
            <DayCell day={d} today={today} />
          </li>
        ))}
      </ul>
      <section aria-label={t('dashboardTiles.calendar.upcoming')}>
        <div className="mt-1">
          {shown.map((item) => (
            <Row
              key={item.key}
              columns={columns}
              cells={[
                <span key="d" className="text-text-muted">
                  {formatTerminalDate(item.date, locale)}
                </span>,
                <span key="i" aria-hidden="true" className="flex">
                  {kindIcon[item.kind]}
                </span>,
                <span key="n" className="font-ui">
                  {item.label}
                </span>,
                item.amount === null ? null : (
                  <Amount
                    key="a"
                    amount={item.amount}
                    kind={item.amount.amountMinor < 0 ? 'expense' : 'income'}
                  />
                ),
              ]}
            />
          ))}
          {items.length === shown.length ? null : (
            <p className="px-pad text-text-muted">
              {t('dashboardTiles.calendar.more', {
                count: items.length - shown.length,
              })}
            </p>
          )}
          {items.length > 0 ? null : (
            <p className="px-pad text-text-muted">
              {t('dashboardTiles.calendar.nothing')}
            </p>
          )}
        </div>
      </section>
    </Tile>
  );
}

/** What is due on a day, in words. */
function dueText(day: CalendarDayView): string {
  const paid = day.bills.filter((bill) => bill.paid).length;
  const unpaid = day.bills.length - paid;
  const parts = [
    ...(day.payday ? [t('dashboardTiles.calendar.payday')] : []),
    ...(unpaid > 0
      ? [t('dashboardTiles.calendar.bills', { count: unpaid })]
      : []),
    ...(paid > 0
      ? [t('dashboardTiles.calendar.paidBills', { count: paid })]
      : []),
    ...(day.ious.length > 0
      ? [t('dashboardTiles.calendar.ious', { count: day.ious.length })]
      : []),
  ];
  return parts.length === 0
    ? t('dashboardTiles.calendar.nothingOn')
    : parts.join(', ');
}

/** A day of the month; it opens the day in Reports. */
function DayCell({ day, today }: { day: CalendarDayView; today: LocalDate }) {
  const isToday = day.date === today;
  return (
    <Link
      to="/reports/$sub"
      params={{ sub: 'calendar' }}
      search={{ day: day.date }}
      aria-current={isToday ? 'date' : undefined}
      aria-label={t('dashboardTiles.calendar.openDay', {
        day: formatLongDay(day.date, locale),
        due: dueText(day),
      })}
      className={cn(
        'flex min-w-0 flex-1 justify-between gap-x-0.5 px-1',
        // Days gone lie back on the pane; what is ahead stands out.
        day.date < today
          ? 'press text-text-muted'
          : 'bg-raised hover:bg-card active:bg-card-raised',
      )}
    >
      <span
        className={cn(
          'h-6',
          isToday && '-ml-1 bg-primary px-1 font-semibold text-on-primary',
        )}
      >
        {Number(day.date.slice(8))}
      </span>
      <span className="flex h-6 items-center gap-px overflow-hidden">
        {marksOf(day, today)
          .slice(0, MARKS)
          .map((mark, index) => (
            <span
              key={index}
              className={cn('size-2 shrink-0', markFill[mark])}
            />
          ))}
      </span>
    </Link>
  );
}
