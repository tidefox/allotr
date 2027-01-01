import type { Money } from '@allotr/shared';
import { useQuery } from '@tanstack/react-query';
import { SkeletonTile } from '@/components/bars';
import { ButtonLink } from '@/components/button-link';
import { ToggleGroup } from '@/components/buttons';
import { Tile } from '@/components/layout';
import { EmptyState } from '@/components/states';
import { useFrameWidth } from '@/components/use-frame-width';
import { formatTerminalDate, formatTerminalDay } from '@/features/today/format';
import { budgetsQuery } from '@/lib/budgets';
import { useDevicePref } from '@/lib/device-prefs';
import { formatMoney } from '@/lib/format-money';
import { cycleDaysQuery, todayQuery } from '@/lib/ledger';
import { t } from '@/messages/t';
import { CycleDays } from './cycle-days.tsx';
import { CycleFigures, type CycleFigure } from './cycle-figures.tsx';
import { CycleTotal } from './cycle-total.tsx';
import { Formula } from './formula.tsx';
import { TileFailed } from './tile-failed.tsx';
import { coverUsedItems, cycleView, paceFigure } from './this-cycle-model.ts';

const locale = 'en';
const money = (amount: Money) => formatMoney(amount, 'symbol', locale);

/**
 * "This cycle" (docs/ui.md §6): each day against the even daily pace, or the
 * running total with its forecast, and the formula behind today's daily
 * figure. All amounts are the server's.
 */
export function ThisCycleTile({
  fill = false,
}: {
  /** Take the height the grid gives, instead of setting one. */
  fill?: boolean;
}) {
  const compact = useFrameWidth() < 600;
  const [view, setView] = useDevicePref('cycleView');
  const today = useQuery(todayQuery);
  const days = useQuery(cycleDaysQuery(today.data?.cycle.openedOn));
  // Only the formula's cover note needs it: the tile works without.
  const budgets = useQuery(budgetsQuery);
  const title = t('dashboardTiles.thisCycle.title');

  if (today.isError || days.isError) {
    return (
      <Tile title={title} span={2} primary>
        <TileFailed
          retry={() => {
            void today.refetch();
            void days.refetch();
          }}
        />
      </Tile>
    );
  }
  if (today.data === undefined || days.data === undefined)
    return <SkeletonTile rows={5} span={2} />;

  const figures = today.data;
  const pace = paceFigure(figures.paceDiff);
  const series = days.data.days;
  const cycle = cycleView(series);
  const first = series[0];
  const last = series.at(-1);
  const place = { day: cycle.day, length: cycle.length };

  const spent: CycleFigure = {
    id: 'spent',
    label: t('dashboardTiles.thisCycle.spent'),
    figure: money(figures.paceSpent),
  };
  const against: CycleFigure = {
    id: 'pace',
    label: t(`dashboardTiles.thisCycle.${pace.status}Pace`),
    figure: money(pace.amount),
    tone: pace.status === 'over' ? 'negative' : 'positive',
  };
  // Out of the pace, but it lowered every day's number, so it is said.
  const spread: readonly CycleFigure[] =
    figures.cycleSpread.amountMinor === 0
      ? []
      : [
          {
            id: 'spread',
            label: t('dashboardTiles.thisCycle.spread'),
            figure: money(figures.cycleSpread),
          },
        ];
  const over: CycleFigure = {
    id: 'over',
    label: t('dashboardTiles.thisCycle.daysOver'),
    figure: String(cycle.daysOver),
    ...(cycle.day > 0
      ? { of: t('dashboardTiles.thisCycle.daysOverOf', { day: cycle.day }) }
      : {}),
    ...(cycle.daysOver > 0 ? { tone: 'negative' } : {}),
  };

  return (
    <Tile
      title={title}
      subtitle={
        first === undefined || last === undefined
          ? undefined
          : compact
            ? t('dashboardTiles.thisCycle.subtitleCompact', place)
            : t('dashboardTiles.thisCycle.subtitle', {
                from: formatTerminalDate(first.date, locale),
                to: formatTerminalDate(last.date, locale),
                ...place,
              })
      }
      actions={
        <>
          <ToggleGroup
            label={t('dashboardTiles.thisCycle.view')}
            options={[
              { id: 'day', label: t('dashboardTiles.thisCycle.viewDay') },
              { id: 'total', label: t('dashboardTiles.thisCycle.viewTotal') },
            ]}
            value={view}
            onChange={setView}
            className="compact:[&_button]:px-2"
          />
          <ButtonLink to="/reports/$sub" params={{ sub: 'cycles' }}>
            {t('dashboardTiles.thisCycle.history')}
          </ButtonLink>
        </>
      }
      span={2}
      primary
      className={fill ? 'min-h-0' : ''}
      bodyClassName="flex min-h-0 flex-col"
    >
      {cycle.reference === null ? (
        <EmptyState
          title={t('dashboardTiles.thisCycle.noCycle')}
          hint={t('dashboardTiles.thisCycle.noCycleHint')}
        />
      ) : view === 'day' ? (
        <CycleDays
          days={series}
          todayIndex={cycle.todayIndex}
          fill={fill}
          figures={[
            spent,
            ...spread,
            against,
            over,
            // A phone has it in the formula under the plot.
            ...(compact
              ? []
              : [
                  {
                    id: 'free',
                    label: t('dashboardTiles.thisCycle.freeUntilPayday'),
                    figure: money(figures.available),
                    ...(figures.available.amountMinor < 0
                      ? { tone: 'negative' as const }
                      : {}),
                  },
                ]),
          ]}
        />
      ) : (
        <>
          <CycleFigures
            figures={[
              spent,
              ...spread,
              {
                id: 'even',
                label: t('dashboardTiles.thisCycle.evenPace'),
                figure: cycle.pace === null ? '—' : money(cycle.pace),
                tone: 'muted',
              },
              against,
              over,
            ]}
          />
          <CycleTotal
            days={series}
            view={cycle}
            currency={days.data.budget.currency}
            fill={fill}
          />
        </>
      )}
      {figures.catchUp === null ? (
        // Over, with something left to spend on the days after today.
        pace.status === 'over' &&
        figures.daysLeft > 1 &&
        figures.dailyBase.amountMinor > 0 ? (
          <p className="mt-2 shrink-0 text-text-muted">
            {t('dashboardTiles.thisCycle.catchUp.daily')}
          </p>
        ) : null
      ) : (
        <p className="mt-2 shrink-0 text-text-muted">
          {t('dashboardTiles.thisCycle.catchUp.back', {
            date: formatTerminalDay(figures.catchUp.until, locale),
          })}{' '}
          <b className="font-medium text-text">
            {t('dashboardTiles.thisCycle.catchUp.spend', {
              amount: money(figures.catchUp.perDay),
            })}
          </b>{' '}
          {t('dashboardTiles.thisCycle.catchUp.from', {
            count: figures.catchUp.days,
          })}
        </p>
      )}
      <Formula
        figures={figures}
        daysLeft={figures.daysLeft}
        squash
        className="mt-2"
        coverUsed={coverUsedItems(budgets.data?.budgets ?? [])}
      />
    </Tile>
  );
}
