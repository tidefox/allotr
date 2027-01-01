import {
  money as moneyOf,
  type CycleDayView,
  type Money,
} from '@allotr/shared';
import { Chart, ChartLegend } from '@/charts/chart';
import { niceTicks } from '@/charts/math';
import { formatDay, formatTerminalDate } from '@/features/today/format';
import { formatMoney, formatMoneyShort } from '@/lib/format-money';
import { t } from '@/messages/t';
import { cycleTicks, type CycleView } from './this-cycle-model.ts';

const locale = 'en';
const money = (amount: Money) => formatMoney(amount, 'symbol', locale);

/**
 * What the cycle cost so far, day after day, against the even pace, and where
 * it is heading: the server's forecast with its 80 % range.
 */
export function CycleTotal({
  days,
  view,
  currency,
  fill,
}: {
  days: readonly CycleDayView[];
  view: CycleView;
  currency: Money['currency'];
  /** Take the height there is; then the plot may be low. */
  fill: boolean;
}) {
  const last = days.at(-1);
  const forecastEnd = last?.forecast ?? undefined;
  const hasForecast =
    view.forecastPoints.length >= 2 && forecastEnd !== undefined;
  // Axis positions, rounded; not amounts anyone is told they have. Fit the
  // drawn lines, not the budget, so a small spend is not squashed at the base.
  const top = Math.max(
    last?.pace.amountMinor ?? 0,
    ...view.spentPoints.map((p) => p.y),
    ...view.forecastPoints.map((p) => p.y),
  );
  // With nothing spent and no pace yet, the line lies on the axis, and one
  // label says it.
  const nothing = top <= 0;
  return (
    <>
      <Chart
        {...(nothing ? { yDomain: [0, 1] as const } : {})}
        className="px-0 pt-4 pb-0"
        height={fill ? 40 : 160}
        grow
        label={t('dashboardTiles.thisCycle.chartLabel')}
        series={[
          {
            id: 'spent',
            label: t('dashboardTiles.thisCycle.spent'),
            color: 'text',
            points: view.spentPoints,
            area: 'solid',
            ...(view.spent === null ? {} : { endLabel: money(view.spent) }),
            // Each day's own figure, not a point on the line.
            hoverLabels: days.flatMap((day) =>
              day.cumulativeSpent === null || day.spent === null
                ? []
                : [
                    t('dashboardTiles.thisCycle.hoverSpent', {
                      day: money(day.spent),
                      total: money(day.cumulativeSpent),
                    }),
                  ],
            ),
          },
          ...(hasForecast
            ? [
                {
                  id: 'forecast',
                  label: t('dashboardTiles.thisCycle.legendForecast'),
                  color: 'text' as const,
                  points: view.forecastPoints,
                  band: view.forecastBand,
                  dashed: true,
                  ...(nothing ? {} : { endLabel: money(forecastEnd) }),
                  hoverLabels: days.flatMap((day) =>
                    day.forecast === null ||
                    day.forecastLow === null ||
                    day.forecastHigh === null
                      ? []
                      : [
                          t('dashboardTiles.thisCycle.hoverForecast', {
                            total: money(day.forecast),
                            low: money(day.forecastLow),
                            high: money(day.forecastHigh),
                          }),
                        ],
                  ),
                },
              ]
            : []),
        ]}
        yTicks={niceTicks(0, top, 4).map((value) => ({
          value,
          label: formatMoneyShort(moneyOf(value, currency), locale),
        }))}
        xTicks={cycleTicks(days.length, view.todayIndex).map((tick) => {
          const day = days[tick.index];
          return {
            value: tick.index,
            label:
              tick.today || day === undefined
                ? t('dashboardTiles.thisCycle.today')
                : formatTerminalDate(day.date, locale),
          };
        })}
        {...(view.reference === null
          ? {}
          : {
              reference: {
                points: view.reference,
                ...(last === undefined || nothing
                  ? {}
                  : { endLabel: money(last.pace) }),
              },
            })}
        {...(view.todayIndex < 0 ? {} : { today: { x: view.todayIndex } })}
        readingTitle={(x) => {
          const day = days[x];
          return day && formatTerminalDate(day.date, locale);
        }}
        table={{
          caption: t('dashboardTiles.thisCycle.chartCaption'),
          headers: [
            t('dashboardTiles.thisCycle.colDay'),
            t('dashboardTiles.thisCycle.colSpent'),
            t('dashboardTiles.thisCycle.colPace'),
          ],
          rows: days.flatMap((day) =>
            day.cumulativeSpent === null
              ? []
              : [
                  [
                    formatDay(day.date, locale),
                    money(day.cumulativeSpent),
                    money(day.pace),
                  ],
                ],
          ),
        }}
      />
      <ChartLegend
        items={[
          {
            label: t('dashboardTiles.thisCycle.legendSpent'),
            mark: 'line',
            color: 'bg-text',
          },
          ...(hasForecast
            ? [
                {
                  label: t('dashboardTiles.thisCycle.legendForecast'),
                  mark: 'line' as const,
                  color: 'bg-outline',
                },
                ...(view.forecastBand.length < 2
                  ? []
                  : [
                      {
                        label: t('dashboardTiles.thisCycle.legendRange'),
                        mark: 'band' as const,
                        color: 'bg-card-raised',
                      },
                    ]),
              ]
            : []),
          {
            label: t('dashboardTiles.thisCycle.legendPace'),
            mark: 'dash',
            color: 'bg-primary',
          },
        ]}
      />
    </>
  );
}
