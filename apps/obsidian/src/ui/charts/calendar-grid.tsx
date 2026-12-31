import type { CalendarDayView, LocalDate, Money } from '@allotr/shared';
import { useRef } from 'react';
import { Bar } from '@/components/bars';
import { clampFraction } from '@/components/cubes';
import { useCubes } from '@/components/use-cubes';
import {
  IconBillLine,
  IconHandCoinLine,
  IconWallet3Line,
} from '@/generated/icons';
import { formatMoney, formatMoneyShort } from '@/lib/format-money';
import type { CurrencyDisplay } from '@/lib/format-money';
import { cn } from '@/lib/utils';
import { leadingBlanks, type MonthRange } from '@/features/calendar/model';
import { charsOf } from '@/lib/chars';

// A month grid (docs/ui.md §4): a well per day with what it cost as a bar of
// cubes. The amounts and marks are the server's; the grid only places them.
// Every day has a text label and the whole month has a table view.

/**
 * How much of its bar a day fills: its cost against the busiest day's, a
 * ratio of two server figures. Null for a day without a bar, still ahead.
 */
export function dayShare(
  spent: Money | null,
  days: readonly CalendarDayView[],
): number | null {
  if (spent === null) return null;
  const peak = Math.max(0, ...days.map((d) => d.spent?.amountMinor ?? 0));
  return peak === 0 ? 0 : clampFraction(spent.amountMinor / peak);
}

/** The marks for a day: b bill, i IOU, $ payday, o outside-funded spending. */
export function dayMarks(day: CalendarDayView): string[] {
  return [
    ...(day.bills.length > 0 ? ['b'] : []),
    ...(day.ious.length > 0 ? ['i'] : []),
    ...(day.payday ? ['$'] : []),
    ...(day.outsideSpent !== null && day.outsideSpent.amountMinor > 0
      ? ['o']
      : []),
  ];
}

export type CalendarGridProps = Readonly<{
  month: MonthRange;
  /** The server's days for the month, in date order. */
  days: readonly CalendarDayView[];
  today: LocalDate;
  picked?: LocalDate | undefined;
  onPick?: (date: LocalDate) => void;
  /** Layer toggles. */
  showHeat?: boolean;
  showDue?: boolean;
  /** Monday-first short names, e.g. ["Mon", …, "Sun"]. */
  weekdays: readonly string[];
  /** The grid, or the same month as a table. */
  view?: 'grid' | 'table';
  /** Table headers: date, spent, due. */
  headers: Readonly<{ date: string; spent: string; due: string }>;
  /** Label for a day: its date, long form. */
  dateLabel: (date: LocalDate) => string;
  /** The date in the table, short enough to stay on one line. */
  tableDate: (date: LocalDate) => string;
  /** The names of the bills, by id; a cell shows them where there is room. */
  billNames: ReadonlyMap<string, string>;
  /** What a payday's cell says, in full and on a phone. */
  paydayText: Readonly<{ long: string; short: string }>;
  /** Label for the marks, e.g. { b: "bill", i: "IOU", $: "payday" }. */
  markNames: Readonly<Record<string, string>>;
  mode?: CurrencyDisplay;
  locale?: string;
  className?: string;
}>;

function dayLabel(
  day: CalendarDayView,
  props: Pick<CalendarGridProps, 'dateLabel' | 'markNames' | 'mode' | 'locale'>,
): string {
  const parts = [props.dateLabel(day.date)];
  if (day.spent !== null) {
    parts.push(formatMoney(day.spent, props.mode, props.locale));
  }
  for (const mark of dayMarks(day)) parts.push(props.markNames[mark] ?? mark);
  return parts.join(', ');
}

type MarkItem = Readonly<{
  key: string;
  icon: typeof IconBillLine;
  name: string;
  /** A bill's or a person's name, set in the text face; a label is not. */
  named?: boolean;
  tone: string;
  iconTone?: string;
}>;

/** What a day's cell lists under its bar: bills, IOUs and outside money. */
function markItems(
  day: CalendarDayView,
  today: LocalDate,
  billNames: ReadonlyMap<string, string>,
  markNames: Readonly<Record<string, string>>,
): MarkItem[] {
  const outside = day.outsideSpent?.amountMinor ?? 0;
  return [
    ...day.bills.map((bill) => ({
      key: `bill-${bill.billId}`,
      icon: IconBillLine,
      name: billNames.get(bill.billId) ?? markNames.b ?? '',
      named: billNames.has(bill.billId),
      ...(bill.paid
        ? { tone: 'text-text-muted' }
        : day.date < today
          ? { tone: 'text-negative' }
          : // `warning` is for marks only, so the icon alone takes it.
            { tone: 'text-text', iconTone: 'text-warning' }),
    })),
    ...day.ious.map((iou) => ({
      key: `iou-${iou.iouId}`,
      icon: IconHandCoinLine,
      name: iou.person,
      named: true,
      tone: 'text-text',
      iconTone: 'text-series-2',
    })),
    ...(outside > 0
      ? [
          {
            key: 'outside',
            icon: IconWallet3Line,
            name: markNames.o ?? '',
            tone: 'text-text-muted',
          },
        ]
      : []),
  ];
}

export function CalendarGrid(props: CalendarGridProps) {
  const {
    month,
    days,
    today,
    picked,
    onPick,
    showHeat = true,
    showDue = true,
    weekdays,
    view = 'grid',
    headers,
    markNames,
    mode = 'symbol',
    locale,
    className,
    billNames,
    paydayText,
    tableDate,
  } = props;
  const blanks = leadingBlanks(month.from);
  const room = useRef<HTMLDivElement>(null);
  const { width } = useCubes(room);
  // A cell holds the day, a cube of air and the longest amount, or no amount
  // is shown at all: one is never cut.
  const amounts = days.map((d) =>
    d.spent === null || d.spent.amountMinor <= 0
      ? ''
      : formatMoneyShort(d.spent, locale),
  );
  const fits =
    Math.floor((width - 3) / 7) - 1 >=
    3 + Math.max(0, ...amounts.map((a) => charsOf(a).length));
  return (
    <div ref={room} className={cn('min-w-0', className)}>
      {view === 'grid' ? (
        <div
          role="group"
          aria-label={month.month}
          className="grid grid-cols-7 gap-1"
        >
          {weekdays.map((name) => (
            <div key={name} className="truncate text-text-muted">
              {name}
            </div>
          ))}
          {Array.from({ length: blanks }, (_, i) => (
            <div key={`blank-${String(i)}`} aria-hidden="true" />
          ))}
          {days.map((day, index) => {
            const items = showDue
              ? markItems(day, today, billNames, markNames)
              : [];
            const payday = showDue && day.payday;
            const isToday = day.date === today;
            const isPicked = day.date === picked;
            const share = showHeat ? dayShare(day.spent, days) : null;
            return (
              <button
                key={day.date}
                type="button"
                aria-label={dayLabel(day, props)}
                aria-pressed={isPicked}
                onClick={() => {
                  onPick?.(day.date);
                }}
                className={cn(
                  'flex min-h-23 min-w-0 flex-col px-1 pb-1 text-left compact:min-h-18 compact:px-0.5',
                  isPicked ? 'bg-selection' : 'press bg-raised',
                )}
              >
                <span
                  aria-hidden="true"
                  className="flex w-full items-center justify-between gap-1"
                >
                  <span className={cn(isToday && 'font-semibold text-primary')}>
                    {Number(day.date.slice(8))}
                  </span>
                  {fits && share !== null ? (
                    <span className="whitespace-nowrap text-text-muted">
                      {amounts[index]}
                    </span>
                  ) : null}
                </span>
                <span aria-hidden="true" className="block h-2 w-full">
                  {share === null ? null : <Bar value={share} label="" />}
                </span>
                <span
                  aria-hidden="true"
                  className="mt-1 flex w-full min-w-0 flex-col compact:flex-row compact:flex-wrap compact:gap-x-0.5"
                >
                  {payday ? (
                    <span className="text-positive">
                      <span className="compact:hidden">{paydayText.long}</span>
                      <span className="hidden compact:inline">
                        {paydayText.short}
                      </span>
                    </span>
                  ) : null}
                  {items.map(
                    ({ key, icon: Icon, name, named, tone, iconTone }) => (
                      <span
                        key={key}
                        title={name}
                        className={cn('flex min-w-0 items-center gap-1', tone)}
                      >
                        <Icon className={cn('size-3.5 shrink-0', iconTone)} />
                        <span
                          className={cn(
                            'truncate compact:hidden',
                            named === true && 'font-ui',
                          )}
                        >
                          {name}
                        </span>
                      </span>
                    ),
                  )}
                </span>
              </button>
            );
          })}
        </div>
      ) : (
        <table className="w-full border-collapse text-left">
          <caption className="sr-only">{month.month}</caption>
          <thead>
            <tr className="text-text-muted">
              <th scope="col" className="px-pad py-1 font-normal">
                {headers.date}
              </th>
              <th scope="col" className="px-pad py-1 text-right font-normal">
                {headers.spent}
              </th>
              <th scope="col" className="px-pad py-1 font-normal">
                {headers.due}
              </th>
            </tr>
          </thead>
          <tbody>
            {days.map((day) => (
              <tr key={day.date}>
                <th
                  scope="row"
                  className="num px-pad py-1 font-normal text-text"
                >
                  {tableDate(day.date)}
                </th>
                <td className="num px-pad py-1 text-right text-text">
                  {day.spent === null
                    ? ''
                    : formatMoney(day.spent, mode, locale)}
                </td>
                <td className="px-pad py-1 text-text-muted">
                  {dayMarks(day)
                    .map((mark) => markNames[mark] ?? mark)
                    .join(', ')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
