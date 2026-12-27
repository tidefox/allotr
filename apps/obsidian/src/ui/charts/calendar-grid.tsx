import type { CalendarDayView, LocalDate, Money } from '@allotr/shared';
import { Bar } from '@/components/bars';
import { clampFraction } from '@/components/cubes';
import { formatMoney, formatMoneyShort } from '@/lib/format-money';
import type { CurrencyDisplay } from '@/lib/format-money';
import { cn } from '@/lib/utils';
import { leadingBlanks, type MonthRange } from '@/features/calendar/model';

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
  } = props;
  const blanks = leadingBlanks(month.from);
  return (
    <div className={cn('min-w-0', className)}>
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
          {days.map((day) => {
            const marks = showDue ? dayMarks(day) : [];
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
                  isPicked ? 'bg-selection' : 'press bg-chrome',
                )}
              >
                <span
                  aria-hidden="true"
                  className="flex w-full items-center justify-between gap-1"
                >
                  <span
                    className={cn(
                      isToday &&
                        'min-w-4 bg-primary text-center font-semibold text-on-primary',
                    )}
                  >
                    {Number(day.date.slice(8))}
                  </span>
                  {/* No room for it on a phone, where the day's list has it. */}
                  <span className="whitespace-nowrap text-text-muted compact:hidden">
                    {share !== null &&
                    day.spent !== null &&
                    day.spent.amountMinor > 0
                      ? formatMoneyShort(day.spent, locale)
                      : ''}
                  </span>
                </span>
                <span aria-hidden="true" className="block h-2 w-full">
                  {share === null ? null : <Bar value={share} label="" />}
                </span>
                <span
                  aria-hidden="true"
                  className="mt-1 flex flex-wrap gap-0.5 leading-[calc(var(--u)*2)]"
                >
                  {marks.map((mark) => (
                    <span
                      key={mark}
                      className={cn(
                        'w-3 text-center text-canvas',
                        mark === '$'
                          ? 'bg-positive'
                          : mark === 'i'
                            ? 'bg-series-2'
                            : mark === 'o'
                              ? 'bg-text-muted'
                              : 'bg-warning',
                      )}
                    >
                      {mark}
                    </span>
                  ))}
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
                  {props.dateLabel(day.date)}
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
