import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import type { SeriesColor } from '@/components/bars';
import { seriesBg, SkeletonTile } from '@/components/bars';
import { Grid, SectionTitle, Stack, Tile } from '@/components/layout';
import { Row } from '@/components/row';
import { amountTrack } from '@/components/row-columns';
import { EmptyState } from '@/components/states';
import { Chart, ChartLegend } from '@/charts/chart';
import { Sparkline } from '@/charts/sparkline';
import { Columns } from '@/charts/columns';
import { CategoryIcon } from '@/components/states';
import { seriesNumber } from '@/lib/category-style';
import { formatMoney } from '@/lib/format-money';
import { categoriesQuery } from '@/lib/ledger';
import { t } from '@/messages/t';
import { PeriodToolbar } from './period-menu.tsx';
import { ReportFailed } from './summary-tab.tsx';
import { reportCategoriesQuery } from './summary-queries.ts';
import { reportParams } from './summary-model.ts';
import {
  TREND_PERIODS,
  hasSpending,
  totalsColumns,
  trendLines,
  versusRows,
} from './trends-model.ts';
import { useReportRange } from './use-report-range.ts';

const locale = 'en';

// Icon, name with its average beside it, sparkline, movement. The movement
// has a width of its own, so the sparklines line up down the list.
const versusColumns = [
  { width: 'calc(var(--u) * 2)' },
  { width: 'minmax(0,1fr)' },
  { width: '3.75rem' },
  { width: amountTrack(7) },
] as const;

function Shell({ children }: { children: ReactNode }) {
  return (
    <Stack className="min-h-full">
      <PeriodToolbar />
      <Grid>{children}</Grid>
    </Stack>
  );
}

// Trends (docs/ui.md §6): category spending across the last periods, the
// selected period against the one before, and the total per period. Every
// figure comes from one `/v1/reports/categories?series=N` read.
export function TrendsTab() {
  const { period, range, ready } = useReportRange();
  const params = reportParams(period, range);
  const summary = useQuery({
    ...reportCategoriesQuery(params ?? { period: 'cycle' }, TREND_PERIODS),
    enabled: params !== null,
  });
  const categories = useQuery(categoriesQuery);

  if (ready && params === null) {
    return (
      <Shell>
        <Tile title={t('reportsShell.period.last-cycle')} span="full">
          <EmptyState
            title={t('reportsShell.period.last-cycle')}
            hint={t('reportsShell.noCycle')}
          />
        </Tile>
      </Shell>
    );
  }
  if (summary.isError) {
    return (
      <Shell>
        <Tile title={t('reportsSummary.trends.linesTitle')} span="full">
          <ReportFailed
            retry={() => {
              void summary.refetch();
            }}
          />
        </Tile>
      </Shell>
    );
  }
  const series = summary.data?.series;
  // Names come from the category list: drawn before it arrives, every line
  // would read "No category" for a moment. A failed list falls back to that.
  const waiting = categories.data === undefined && !categories.isError;
  if (!ready || series === undefined || waiting) {
    return (
      <Shell>
        <SkeletonTile span={2} rows={5} />
        <SkeletonTile rows={4} />
      </Shell>
    );
  }
  const cats = categories.data?.categories ?? [];
  if (!hasSpending(series)) {
    return (
      <Shell>
        <Tile title={t('reportsSummary.trends.linesTitle')} span="full">
          <EmptyState
            title={t('reportsSummary.trends.emptyTitle')}
            hint={t('reportsSummary.trends.emptyHint')}
          />
        </Tile>
      </Shell>
    );
  }
  const count = series.periods.length;
  const unit = t(
    params?.period === 'month'
      ? 'reportsSummary.trends.perMonth'
      : 'reportsSummary.trends.perCycle',
  );
  const lines = trendLines(series, cats, locale);
  const shownIds = new Set(lines.series.map((s) => s.id));
  const versus = versusRows(series, cats).filter((row) =>
    shownIds.has(row.key),
  );
  const running = period === 'cycle' || period === 'month';
  const totals = totalsColumns(series, locale, running);
  return (
    <Shell>
      <Tile
        title={t('reportsSummary.trends.linesTitle')}
        subtitle={unit}
        span={2}
        bodyClassName="flex flex-col"
      >
        <Chart
          label={t('reportsSummary.trends.linesSummary', { count })}
          series={lines.series}
          yTicks={lines.yTicks}
          xTicks={lines.xTicks}
          readingTitle={(x) => lines.periods[x]}
          table={lines.table}
          height={170}
          grow
          labelsBeside
          className="px-0"
        />
        <ChartLegend
          items={[
            ...lines.series.map((s) => ({
              label: s.label,
              named: true,
              mark: 'line' as const,
              color: seriesBg[s.color as SeriesColor],
            })),
            ...(lines.leftOut === null
              ? []
              : [
                  {
                    label: lines.leftOut.name,
                    named: true,
                    after: t('reportsSummary.trends.leftOut', {
                      amount: formatMoney(
                        lines.leftOut.amount,
                        'symbol',
                        locale,
                      ),
                    }),
                    mark: 'none' as const,
                  },
                ]),
          ]}
        />
      </Tile>
      <Tile
        title={t('reportsSummary.trends.vsTitle')}
        subtitle={t('reportsSummary.trends.vsSubtitle')}
        // The whole row where the lines leave it alone on one.
        className="cols2:col-span-2 cols3:col-span-1 cols4:col-span-2"
        bodyClassName="flex flex-col px-0 pb-2.5"
      >
        {versus.map((row) => (
          <Row
            key={row.key}
            columns={versusColumns}
            cells={[
              row.icon === null ? null : (
                <CategoryIcon
                  name={row.icon}
                  color={seriesNumber(row.colour)}
                />
              ),
              <span key="n" className="font-sans">
                {row.name}
                <span className="text-text-muted">
                  {' '}
                  {t('reportsSummary.trends.average', {
                    amount: formatMoney(row.average, 'symbol', locale),
                  })}
                </span>
              </span>,
              <Sparkline
                key="s"
                points={row.points}
                color={row.colour}
                className="h-1.5"
                label={t('reportsSummary.trends.sparkLabel', {
                  name: row.name,
                })}
              />,
              row.movement === null ? null : (
                <span
                  key="m"
                  className={cn(
                    'num block text-right',
                    row.movement === 'up' && 'text-negative',
                    row.movement === 'down' && 'text-positive',
                    row.movement === 'same' && 'text-text-muted',
                  )}
                >
                  {row.movement === 'up'
                    ? `↑ ${row.percent === null ? t('reportsSummary.trends.up') : `${String(row.percent)}%`}`
                    : row.movement === 'down'
                      ? `↓ ${row.percent === null ? t('reportsSummary.trends.down') : `${String(row.percent)}%`}`
                      : `↔ ${t('reportsSummary.trends.same')}`}
                </span>
              ),
            ]}
          />
        ))}
        <div className="px-pad">
          <SectionTitle>{t('reportsSummary.trends.totalsTitle')}</SectionTitle>
        </div>
        <div className="flex min-h-0 flex-1 flex-col px-pad">
          <Columns
            height={120}
            data={totals.columns}
            label={t('reportsSummary.trends.totalsSummary', { count })}
          />
          {running ? (
            <ChartLegend
              items={[
                {
                  label: t('reportsSummary.trends.inProgress', {
                    period:
                      totals.columns[totals.columns.length - 1]?.xLabel ?? '',
                  }),
                  mark: 'line',
                  color: 'bg-primary',
                },
              ]}
            />
          ) : null}
        </div>
        {/* A table ignores its own size, so the wrapper hides it. */}
        <div className="sr-only">
          <table>
            <caption>{t('reportsSummary.trends.totalsCaption')}</caption>
            <thead>
              <tr>
                <th>{t('reportsSummary.trends.period')}</th>
                <th>{t('reportsSummary.trends.spent')}</th>
              </tr>
            </thead>
            <tbody>
              {totals.rows.map((cells) => (
                <tr key={cells[0]}>
                  {cells.map((cell, i) => (
                    <td key={i}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Tile>
    </Shell>
  );
}
