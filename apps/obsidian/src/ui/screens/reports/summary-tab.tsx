import { chars, amountTrack } from '@/components/row-columns';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useMemo, useRef, useState } from 'react';
import { localDate, money as moneyOf, type Money } from '@allotr/shared';
import { Amount } from '@/components/amount';
import { formatMoney } from '@/lib/format-money';
import { Bar, ShareBar, SkeletonTile } from '@/components/bars';
import { Button } from '@/components/buttons';
import { Grid, Stack, Tile } from '@/components/layout';
import { Row, TreeRow } from '@/components/row';
import { CategoryIcon, EmptyState } from '@/components/states';
import { ChartLegend } from '@/charts/chart';
import { DayColumns } from '@/charts/day-columns';
import { amountChars } from './amount-width.ts';
import { useCubes } from '@/components/use-cubes';
import { useFrameWidth } from '@/components/use-frame-width';
import { formatMoneyShort } from '@/lib/format-money';
import { CycleFigures } from '../dashboard/tiles/cycle-figures.tsx';
import { StatRows, type MeasuredStat } from './stat-rows.tsx';
import { budgetsQuery } from '@/lib/budgets';
import {
  calendarQuery,
  categoriesQuery,
  cycleDaysQuery,
  cyclesQuery,
  todayQuery,
} from '@/lib/ledger';
import { formatRate } from './cycles-model.ts';
import { periodPace } from '../dashboard/tiles/budgets.ts';
import { seriesNumber } from '@/lib/category-style';
import { t } from '@/messages/t';
import { shareText } from '@/lib/share-text';
import { cn } from '@/lib/utils';
import { PeriodToolbar } from './period-menu.tsx';
import type { ReportPeriod } from './reports-search.ts';
import { reportPayeesQuery, reportCategoriesQuery } from './summary-queries.ts';
import {
  budgetsByCategory,
  categoryRows,
  outsideRows,
  cycleDayFigures,
  cycleOf,
  dayChart,
  fractionOf,
  monthDayFigures,
  reportParams,
  shareSegments,
  statFigures,
  visibleRows,
  type CategoryRow,
  type DayFigure,
  type ReportParams,
} from './summary-model.ts';
import { useReportRange } from './use-report-range.ts';

const locale = 'en';
// Only a placeholder key for the month read, which waits until dates exist.
const FALLBACK_DAY = localDate('2000-01-01');

// Lead is added by the row; icon, name, bar, spent, budget, share. Phones
// drop the budget column and narrow the bar, as the locked design does.
// The amount tracks take the longest amount of the list, so the bars line up.
const categoryColumns = (spent: number, budget: number) =>
  [
    { width: 'calc(var(--u) * 2)' },
    { width: 'minmax(0,1fr)', at: { compact: 'minmax(0,1.6fr)' } },
    {
      width: 'minmax(3.125rem,1.8fr)',
      at: { compact: 'minmax(1.875rem,1fr)' },
    },
    { width: amountTrack(spent) },
    { width: amountTrack(budget), from: 'medium' },
    { width: chars(5), at: { compact: chars(4) } },
  ] as const;

// The whole row where the categories leave the payees alone on one.
const payeeSpan = 'cols2:col-span-2 cols3:col-span-1 cols4:col-span-2';

const payeeColumns = [
  { width: 'minmax(0,1fr)' },
  { width: chars(4) },
  { width: 'auto' },
] as const;

/** A tile body for a failed read, with a retry. */
export function ReportFailed({ retry }: { retry: () => void }) {
  return (
    <div role="alert" className="flex items-center gap-2 py-2">
      <span className="text-negative">{t('reportsSummary.loadFailed')}</span>
      <Button onPress={retry}>{t('reportsSummary.retry')}</Button>
    </div>
  );
}

// The sub-tab's stack: the toolbar, then stats and tiles with the stack's
// gaps between them.

// Summary (docs/ui.md §6): the period's figures, spending by category, top
// payees and spending per day. Every amount is the server's.
export function SummaryTab() {
  const { period, range, ready } = useReportRange();
  const params = reportParams(period, range);
  if (ready && params === null) {
    return (
      <Stack className="min-h-full">
        <PeriodToolbar />
        <Grid>
          <Tile title={t('reportsShell.period.last-cycle')} span="full">
            <EmptyState
              title={t('reportsShell.period.last-cycle')}
              hint={t('reportsShell.noCycle')}
            />
          </Tile>
        </Grid>
      </Stack>
    );
  }
  if (!ready || params === null) {
    return (
      <Stack className="min-h-full">
        <PeriodToolbar />
        <Grid>
          <SkeletonTile span="full" />
          <SkeletonTile span={2} rows={5} />
          <SkeletonTile rows={4} />
        </Grid>
      </Stack>
    );
  }
  return (
    <Stack className="min-h-full">
      <PeriodToolbar />
      <StatsRow params={params} />
      <Grid>
        <CategoriesTile params={params} />
        <PayeesTile params={params} period={period} />
        <DaysTile params={params} />
      </Grid>
    </Stack>
  );
}

function StatsRow({ params }: { params: ReportParams }) {
  const { period } = useReportRange();
  const cycles = useQuery(cyclesQuery);
  const today = useQuery(todayQuery);
  const summary = useQuery(reportCategoriesQuery(params, 1));
  if (cycles.data === undefined || summary.data === undefined) {
    return <SkeletonTile span="full" rows={2} />;
  }
  const cycle = cycleOf(period, cycles.data.cycles);
  const figures = statFigures(cycle, summary.data);
  const missing =
    figures.missingRates.length === 0
      ? {}
      : {
          sub: t('reportsSummary.stats.missingRates', {
            currencies: figures.missingRates.join(', '),
          }),
        };
  const money = (amount: Money) => <Amount amount={amount} locale={locale} />;
  const text = (amount: Money) => formatMoney(amount, 'symbol', locale);
  // The open cycle's allocation and daily number; a closed period has none.
  const running = period === 'cycle' ? today.data : undefined;
  const rate = cycle?.savingsRate ?? null;
  const stats: MeasuredStat[] = [
    {
      label: t('reportsSummary.stats.spent', {
        period: t(`reportsShell.period.${period}`),
      }),
      figure: money(figures.spent),
      measure: text(figures.spent),
      ...(running === undefined
        ? {}
        : {
            sub: t('reportsSummary.stats.inclBills', {
              amount: formatMoney(
                running.allocation.paidBills,
                'symbol',
                locale,
              ),
            }),
          }),
      ...missing,
    },
    {
      label: t('reportsSummary.stats.income'),
      figure: money(figures.income),
      measure: text(figures.income),
      tone: 'positive',
      ...missing,
    },
    ...(figures.otherInflows.amountMinor === 0
      ? []
      : [
          {
            label: t('reportsSummary.stats.otherInflows'),
            figure: money(figures.otherInflows),
            measure: text(figures.otherInflows),
            sub: t('reportsSummary.stats.otherInflowsSub'),
            ...missing,
          },
        ]),
    ...(figures.outside.amountMinor === 0
      ? []
      : [
          {
            label: t('reportsSummary.stats.outside'),
            figure: money(figures.outside),
            measure: text(figures.outside),
            sub: t('reportsSummary.stats.outsideSub'),
            ...missing,
          },
        ]),
    ...(figures.adjustments === undefined
      ? []
      : [
          {
            label: t('reportsSummary.stats.adjustments'),
            figure: money(figures.adjustments),
            measure: text(figures.adjustments),
            sub: t('reportsSummary.stats.adjustmentsSub'),
            ...missing,
          },
        ]),
    {
      label: t('reportsSummary.stats.saved'),
      // A cycle carries the server's rate; a month has only the amount.
      figure: rate === null ? money(figures.saved) : formatRate(rate),
      measure: rate === null ? text(figures.saved) : formatRate(rate),
      ...(rate === null
        ? {}
        : {
            sub: t('reportsSummary.stats.toSavings', {
              amount: formatMoney(figures.saved, 'symbol', locale),
            }),
            bar: {
              fraction: Math.max(0, rate) / 10000,
              label: t('reportsSummary.stats.savedBar'),
            },
          }),
      ...missing,
    },
    {
      label: t('reportsSummary.stats.average'),
      figure: money(figures.average),
      measure: text(figures.average),
      ...(running === undefined
        ? {}
        : {
            sub: t('reportsSummary.stats.dailyNumber', {
              amount: formatMoney(running.todayAllowance, 'symbol', locale),
            }),
            bar: {
              fraction: fractionOf(
                figures.average.amountMinor,
                running.todayAllowance.amountMinor,
              ),
              label: t('reportsSummary.stats.averageBar'),
            },
          }),
      ...missing,
    },
  ];
  return <StatRows stats={stats} />;
}

function CategoriesTile({ params }: { params: ReportParams }) {
  const { period } = useReportRange();
  const summary = useQuery(reportCategoriesQuery(params, 1));
  const categories = useQuery(categoriesQuery);
  const budgets = useQuery(budgetsQuery);
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const width = useFrameWidth();
  const rows = useMemo(
    () =>
      summary.data === undefined
        ? []
        : categoryRows(
            summary.data,
            summary.data.spendingTotal,
            categories.data?.categories ?? [],
            budgetsByCategory(
              budgets.data?.budgets ?? [],
              budgets.data?.parents ?? [],
              period,
              budgets.data?.periodRule ?? 'cycle',
            ),
          ),
    [summary.data, categories.data, budgets.data, period],
  );
  const outside = useMemo(
    () =>
      summary.data === undefined
        ? []
        : outsideRows(summary.data, categories.data?.categories ?? []),
    [summary.data, categories.data],
  );
  if (summary.isError) {
    return (
      <Tile title={t('reportsSummary.categories.title')} span={2}>
        <ReportFailed
          retry={() => {
            void summary.refetch();
          }}
        />
      </Tile>
    );
  }
  if (summary.data === undefined) return <SkeletonTile span={2} rows={5} />;
  const shown = visibleRows(rows, folded);
  const columns = categoryColumns(
    amountChars(
      rows.map((r) => r.amount),
      9,
    ),
    amountChars(
      rows.map((r) => r.budget),
      9,
    ),
  );
  const groups = [
    ...new Set(rows.filter((r) => r.role === 'parent').map((r) => r.group)),
  ];
  const allFolded = groups.length > 0 && groups.every((g) => folded.has(g));
  const toggle = (group: string) => {
    setFolded((current) => {
      const next = new Set(current);
      if (!next.delete(group)) next.add(group);
      return next;
    });
  };
  // The even-pace tick only means something against this period's budgets.
  const pace =
    budgets.data === undefined || !rows.some((r) => r.budget !== null)
      ? null
      : periodPace(budgets.data);
  return (
    <Tile
      title={t('reportsSummary.categories.title')}
      // A phone drops the budget column.
      subtitle={t(
        width < 600
          ? 'reportsSummary.categories.subtitlePhone'
          : 'reportsSummary.categories.subtitle',
      )}
      span={2}
      bodyClassName="px-0 pb-0"
      actions={
        groups.length === 0 ? undefined : (
          <Button
            onPress={() => {
              setFolded(allFolded ? new Set() : new Set(groups));
            }}
          >
            {allFolded
              ? t('reportsSummary.categories.expandAll')
              : t('reportsSummary.categories.collapseAll')}
          </Button>
        )
      }
    >
      {rows.length === 0 && outside.length === 0 ? (
        <EmptyState
          title={t('reportsSummary.categories.emptyTitle')}
          hint={t('reportsSummary.categories.emptyHint')}
        />
      ) : (
        <>
          {rows.length === 0 ? null : (
            <div className="px-pad pb-2.5">
              <ShareBar
                className="h-3.5"
                segments={shareSegments(rows)}
                label={t('reportsSummary.categories.share')}
              />
            </div>
          )}
          {shown.map((row) => (
            <CategoryLine
              key={row.key}
              row={row}
              // Nothing to fold, no room for handles.
              flat={groups.length === 0}
              columns={columns}
              pace={pace?.fraction}
              folded={folded.has(row.group)}
              onToggle={() => {
                toggle(row.group);
              }}
            />
          ))}
          {outside.length === 0 ? null : (
            <section
              aria-label={t('reportsSummary.categories.outside')}
              className="border-t-2 text-text-muted"
            >
              <h3 className="px-pad py-1.5">
                {t('reportsSummary.categories.outside')}
              </h3>
              {outside.map((row) => (
                <Row
                  key={row.key}
                  columns={[{ width: 'minmax(0,1fr)' }, { width: 'auto' }]}
                  cells={[
                    <span key="name" className="font-sans">
                      {row.name}
                    </span>,
                    <span key="amount" className="block text-right">
                      <Amount amount={row.amount} locale={locale} />
                    </span>,
                  ]}
                />
              ))}
            </section>
          )}
          {pace === null ? null : (
            <ChartLegend
              className="px-pad"
              items={[
                {
                  label: t('reportsSummary.categories.pace', {
                    day: pace.day,
                    length: pace.length,
                  }),
                  mark: 'tick',
                  color: 'bg-text',
                },
              ]}
            />
          )}
        </>
      )}
    </Tile>
  );
}

function CategoryLine({
  row,
  flat,
  columns,
  pace,
  folded,
  onToggle,
}: {
  row: CategoryRow;
  flat: boolean;
  columns: ReturnType<typeof categoryColumns>;
  pace: number | undefined;
  folded: boolean;
  onToggle: () => void;
}) {
  const share = shareText(row.shareBp);
  const cells = [
    row.icon === null ? (
      <span key="icon" aria-hidden="true" className="block size-4" />
    ) : (
      <CategoryIcon
        key="icon"
        name={row.icon}
        color={seriesNumber(row.colour)}
      />
    ),
    <span key="name" className="font-sans">
      {row.name}
    </span>,
    row.budget === null ? (
      <span key="bar" className="text-text-muted">
        {/* A phone's bar column has no room for the words. */}
        <span className="compact:sr-only">
          {t('reportsSummary.categories.noBudget')}
        </span>
        <span aria-hidden="true" className="hidden compact:inline">
          —
        </span>
      </span>
    ) : (
      // Room for the pace tick, which reaches past the track.
      <div key="bar" className="py-[3px]">
        <Bar
          value={row.budgetFraction}
          over={row.over}
          pace={pace}
          label={t('reportsSummary.categories.barLabel', {
            name: row.name,
            share,
          })}
        />
      </div>
    ),
    <span key="spent" className="block text-right">
      <Amount amount={row.amount} locale={locale} />
    </span>,
    row.budget === null ? (
      <span key="budget" className="block text-right text-text-muted">
        —
      </span>
    ) : (
      <span key="budget" className="block text-right text-text-muted">
        <Amount amount={row.budget} locale={locale} />
      </span>
    ),
    <span key="share" className="num block text-right text-text-muted">
      {share}
    </span>,
  ];
  if (flat) return <Row columns={columns} cells={cells} />;
  if (row.role === 'flat') {
    return (
      <Row
        columns={[{ width: 'calc(var(--u) * 3)' }, ...columns]}
        cells={[null, ...cells]}
      />
    );
  }
  return (
    <TreeRow
      role={row.role}
      expanded={!folded}
      onToggle={onToggle}
      label={t('reportsSummary.categories.fold', { name: row.name })}
      columns={columns}
      cells={cells}
      {...(row.role === 'parent' ? { className: 'font-semibold' } : {})}
    />
  );
}

function PayeesTile({
  params,
  period,
}: {
  params: ReportParams;
  period: ReportPeriod;
}) {
  const navigate = useNavigate();
  const payees = useQuery(reportPayeesQuery(params));
  if (payees.isError) {
    return (
      <Tile title={t('reportsSummary.payees.title')} className={payeeSpan}>
        <ReportFailed
          retry={() => {
            void payees.refetch();
          }}
        />
      </Tile>
    );
  }
  if (payees.data === undefined) return <SkeletonTile rows={4} />;
  // With no payee at all there is nothing to rank, only how to add one.
  const sections = payees.data.currencies.some((c) => c.payees.length > 0)
    ? payees.data.currencies.filter(
        (c) => c.payees.length > 0 || c.unnamed !== null,
      )
    : [];
  const several = sections.length > 1;
  return (
    <Tile
      title={t('reportsSummary.payees.title')}
      className={payeeSpan}
      bodyClassName="px-0 pb-0"
    >
      {sections.length === 0 ? (
        <EmptyState
          title={t('reportsSummary.payees.emptyTitle')}
          hint={t('reportsSummary.payees.emptyHint')}
        />
      ) : (
        sections.map((section) => (
          <div key={section.currency}>
            {several ? (
              <p className="px-pad py-1 text-text-muted">
                {t('reportsSummary.payees.currency', {
                  currency: section.currency,
                })}
              </p>
            ) : null}
            {section.payees.map((p) => (
              <Row
                key={p.payee}
                columns={payeeColumns}
                onPress={() => {
                  void navigate({
                    to: '/transactions',
                    search: {
                      payee: p.payee,
                      ...(period === 'cycle' ? {} : { period }),
                    },
                  });
                }}
                cells={[
                  <span key="n" className="font-sans">
                    {p.payee}
                  </span>,
                  <span
                    key="c"
                    className="num block text-right text-text-muted"
                  >
                    {t('reportsSummary.payees.entries', { count: p.count })}
                  </span>,
                  <span key="t" className="block text-right">
                    <Amount amount={p.total} locale={locale} />
                  </span>,
                ]}
              />
            ))}
            {section.unnamed === null ? null : (
              <Row
                columns={payeeColumns}
                cells={[
                  <span key="n" className="font-sans text-text-muted">
                    {t('reportsSummary.payees.unnamed')}
                  </span>,
                  <span
                    key="c"
                    className="num block text-right text-text-muted"
                  >
                    {t('reportsSummary.payees.entries', {
                      count: section.unnamed.count,
                    })}
                  </span>,
                  <span key="t" className="block text-right">
                    <Amount amount={section.unnamed.total} locale={locale} />
                  </span>,
                ]}
              />
            )}
            {section.more === 0 ? null : (
              <p className="px-pad py-1 text-text-muted">
                {t('reportsSummary.payees.more', { count: section.more })}
              </p>
            )}
          </div>
        ))
      )}
    </Tile>
  );
}

function DaysTile({ params }: { params: ReportParams }) {
  const { period, range, today } = useReportRange();
  const cycles = useQuery(cyclesQuery);
  const cycle = cycleOf(period, cycles.data?.cycles ?? []);
  const days = useQuery(cycleDaysQuery(cycle?.openedOn));
  const calendar = useQuery({
    ...calendarQuery(range?.from ?? FALLBACK_DAY, range?.to ?? FALLBACK_DAY),
    enabled: params.period === 'month' && range?.from !== undefined,
  });
  const source = params.period === 'cycle' ? days : calendar;
  if (source.isError) {
    return (
      <Tile title={t('reportsSummary.days.title')} span="full">
        <ReportFailed
          retry={() => {
            void source.refetch();
          }}
        />
      </Tile>
    );
  }
  const figures =
    params.period === 'cycle'
      ? days.data === undefined
        ? undefined
        : cycleDayFigures(days.data.days)
      : calendar.data === undefined
        ? undefined
        : monthDayFigures(calendar.data);
  if (figures === undefined) return <SkeletonTile span="full" rows={3} />;
  return (
    <DaysChart
      figures={figures}
      byPace={params.period === 'cycle'}
      today={today}
    />
  );
}

/** Cubes the figures take beside the plot, from this many cubes of width. */
const ASIDE = 22;
const ASIDE_FROM = 96;

function DaysChart({
  figures,
  byPace,
  today,
}: {
  figures: readonly DayFigure[];
  /** A cycle has an even daily pace, so its days can be over it. */
  byPace: boolean;
  today: string | undefined;
}) {
  const room = useRef<HTMLDivElement>(null);
  const { width } = useCubes(room);
  const chart = dayChart(figures, locale);
  const aside = width >= ASIDE_FROM ? ASIDE : 0;
  const currency = figures.find((f) => f.spent !== null)?.spent?.currency;
  const empty = chart.spentCount === 0;
  return (
    <Tile
      title={t('reportsSummary.days.title')}
      subtitle={
        empty
          ? undefined
          : t(
              byPace
                ? 'reportsSummary.days.subtitle'
                : 'reportsSummary.days.subtitleMonth',
              { count: chart.days.length },
            )
      }
      span="full"
      bodyClassName="flex flex-col"
    >
      <div
        ref={room}
        className={cn(
          'flex flex-1 flex-col',
          !empty && (aside > 0 ? 'min-h-28' : 'min-h-40'),
        )}
      >
        {empty ? (
          <EmptyState
            title={t('reportsSummary.days.emptyTitle')}
            hint={t('reportsSummary.days.emptyHint')}
          />
        ) : (
          <DayColumns
            className="min-h-0 flex-1"
            aside={aside}
            days={chart.days}
            today={figures.findIndex((f) => f.date === today)}
            label={
              byPace
                ? t('reportsSummary.days.summary', { over: chart.overCount })
                : t('reportsSummary.days.summaryPlain')
            }
            table={{
              caption: t('reportsSummary.days.caption'),
              headers: [
                t('reportsSummary.days.day'),
                t('reportsSummary.days.spent'),
                t('reportsSummary.days.over'),
              ],
              rows: chart.rows,
            }}
          >
            {(worth) => (
              <CycleFigures
                stacked={aside > 0}
                className={aside > 0 ? 'min-w-0' : 'mb-2'}
                figures={[
                  ...(byPace
                    ? [
                        {
                          id: 'over',
                          label: t('reportsSummary.days.overFigure'),
                          figure: String(chart.overCount),
                          of: t('reportsSummary.days.overOf', {
                            days: chart.spentCount,
                          }),
                          ...(chart.overCount > 0
                            ? { tone: 'negative' as const }
                            : {}),
                        },
                      ]
                    : []),
                  ...(worth === 0 || currency === undefined
                    ? []
                    : [
                        {
                          id: 'cube',
                          label: t('reportsSummary.days.oneCube'),
                          figure: formatMoneyShort(
                            moneyOf(worth, currency),
                            locale,
                          ),
                          cube: true,
                        },
                      ]),
                ]}
              />
            )}
          </DayColumns>
        )}
      </div>
    </Tile>
  );
}
