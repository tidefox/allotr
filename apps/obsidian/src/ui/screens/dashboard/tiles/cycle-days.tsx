import {
  money as moneyOf,
  type CycleDayView,
  type Money,
} from '@allotr/shared';
import { useRef } from 'react';
import { DayColumns } from '@/charts/day-columns';
import { useCubes } from '@/components/use-cubes';
import { formatDay, formatTerminalDate } from '@/features/today/format';
import { formatMoney, formatMoneyShort } from '@/lib/format-money';
import { t } from '@/messages/t';
import {
  CycleFigures,
  figureWidth,
  type CycleFigure,
} from './cycle-figures.tsx';
import {
  dailyPace,
  FIGURE_ROWS,
  figureRows,
  figuresAside,
  isOver,
} from './this-cycle-model.ts';

const locale = 'en';
const money = (amount: Money) => formatMoney(amount, 'symbol', locale);

/**
 * Rows of cubes where the page scrolls and the plot sets its own height. Beside
 * the figures it is as tall as they are, and at least this.
 */
const BESIDE = 26;
const ABOVE = 20;

/**
 * What each day of the cycle cost against the even daily pace, with the key
 * figures above or beside it, whichever leaves the days more cubes.
 */
export function CycleDays({
  days,
  todayIndex,
  figures,
  fill,
}: {
  days: readonly CycleDayView[];
  todayIndex: number;
  figures: readonly CycleFigure[];
  /** Take the height there is, instead of setting one. */
  fill: boolean;
}) {
  const room = useRef<HTMLDivElement>(null);
  const { width, height } = useCubes(room);
  const pace = dailyPace(days);
  const oneCube = (worth: string): CycleFigure => ({
    id: 'cube',
    label: t('dashboardTiles.thisCycle.oneCube'),
    figure: worth,
    cube: true,
  });
  const all = [
    ...figures,
    // About as long as the real one, which the plot decides later.
    oneCube(
      pace === null
        ? ''
        : formatMoneyShort(
            { ...pace, amountMinor: Math.max(0, pace.amountMinor) },
            locale,
          ),
    ),
  ].map(figureWidth);
  const beside = Math.max(BESIDE, all.length * FIGURE_ROWS);
  const above = figureRows(all, width) * FIGURE_ROWS + 1;
  const aside = figuresAside(
    all,
    days.length,
    width,
    fill ? { beside: height, above: height - above } : { beside, above: ABOVE },
  );
  const rows = aside > 0 ? beside : ABOVE + above;
  return (
    <div
      ref={room}
      className={fill ? 'flex min-h-0 flex-1 flex-col' : 'flex flex-col'}
      style={fill ? undefined : { height: `calc(var(--u) * ${String(rows)})` }}
    >
      <DayColumns
        className="min-h-0 flex-1"
        aside={aside}
        days={days.map((day) => ({
          id: day.date,
          day: Number(day.date.slice(8)),
          value: day.spent?.amountMinor ?? null,
          over: isOver(day),
          limit: day.dailyPace.amountMinor,
          reading: reading(day),
        }))}
        today={todayIndex}
        {...(pace === null
          ? {}
          : {
              limit: {
                value: pace.amountMinor,
                // Spread spending can take all of it; less than nothing a day
                // is not a pace to tell anyone.
                label:
                  pace.amountMinor > 0
                    ? t('dashboardTiles.thisCycle.aDay', {
                        amount: money(pace),
                      })
                    : '',
              },
            })}
        label={t('dashboardTiles.thisCycle.daysLabel', {
          amount: pace === null ? '' : money(pace),
        })}
        table={{
          caption: t('dashboardTiles.thisCycle.daysCaption'),
          headers: [
            t('dashboardTiles.thisCycle.colDay'),
            t('dashboardTiles.thisCycle.colSpent'),
          ],
          rows: days.flatMap((day) =>
            day.spent === null
              ? []
              : [[formatDay(day.date, locale), money(day.spent)]],
          ),
        }}
      >
        {(worth) => (
          <CycleFigures
            stacked={aside > 0}
            className={aside > 0 ? 'min-w-0' : 'mb-2'}
            figures={[
              ...figures,
              ...(pace === null || worth === 0
                ? []
                : [
                    oneCube(
                      formatMoneyShort(moneyOf(worth, pace.currency), locale),
                    ),
                  ]),
            ]}
          />
        )}
      </DayColumns>
    </div>
  );
}

function reading(day: CycleDayView): string {
  const date = formatTerminalDate(day.date, locale);
  if (day.spent === null)
    return t('dashboardTiles.thisCycle.readDayAhead', { date });
  return t(
    isOver(day)
      ? 'dashboardTiles.thisCycle.readDayOver'
      : 'dashboardTiles.thisCycle.readDay',
    { date, spent: money(day.spent) },
  );
}
