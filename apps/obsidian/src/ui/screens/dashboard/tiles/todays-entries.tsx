import { chars } from '@/components/row-columns';
import { addDays, type LocalDate, type TodayView } from '@allotr/shared';
import { queryOptions, skipToken, useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useRef } from 'react';
import { Amount } from '@/components/amount';
import { SkeletonTile } from '@/components/bars';
import { Tile } from '@/components/layout';
import { Row } from '@/components/row';
import type { RowColumn } from '@/components/row-columns';
import { CategoryIcon, EmptyState } from '@/components/states';
import { useCubes } from '@/components/use-cubes';
import { formatTerminalDay } from '@/features/today/format';
import { IconMoneyDollarCircleLine } from '@/generated/icons';
import { call } from '@/lib/api';
import { charsOf } from '@/lib/chars';
import { seriesNumber } from '@/lib/category-style';
import { endpoints } from '@/lib/endpoints';
import { formatMoney } from '@/lib/format-money';
import { useIsFresh } from '@/lib/fresh-entry';
import {
  accountsQuery,
  categoriesQuery,
  entriesOnQuery,
  todayQuery,
} from '@/lib/ledger';
import { t } from '@/messages/t';
import { TileFailed } from './tile-failed.tsx';
import {
  byDay,
  dashboardEntries,
  entryAmountKind,
  type DashboardEntry,
} from './todays-entries-model.ts';

const locale = 'en';
/** Entries of the days before, enough to fill a tall pane. */
const EARLIER = 30;

const columns: readonly RowColumn[] = [
  { width: 'calc(var(--u) * 2)' },
  { width: 'minmax(0, 1fr)' },
  { width: 'max-content' },
];
const timedColumns: readonly RowColumn[] = [{ width: chars(5) }, ...columns];

/** A pane that takes the height that is left and scrolls inside. */
const fillProps = (title: string) => ({
  scroll: title,
  className: 'min-h-26 flex-1',
});

/** Under ['transactions'], so any new entry refreshes it. */
function earlierQuery(today: LocalDate | undefined, enabled: boolean) {
  const to = today === undefined ? undefined : addDays(today, -1);
  return queryOptions({
    queryKey: ['transactions', { to, limit: EARLIER }],
    queryFn:
      to === undefined || !enabled
        ? skipToken
        : () => call(endpoints.transactions, { query: { to, limit: EARLIER } }),
  });
}

/**
 * Today's entries (docs/ui.md §6): time, icon, payee or note with its category,
 * amount; the title bar counts them and shows the server's spent today. With
 * a height of its own the pane goes on with the days before.
 */
export function TodaysEntriesTile({
  fill = false,
}: {
  /** Take the height that is left, list earlier days and scroll inside. */
  fill?: boolean;
}) {
  const today = useQuery(todayQuery);
  const entries = useQuery(entriesOnQuery(today.data?.today));
  // Only an addition: the tile works without.
  const earlier = useQuery(earlierQuery(today.data?.today, fill));
  const accounts = useQuery(accountsQuery);
  const categories = useQuery(categoriesQuery);
  const title = t('dashboardTiles.todaysEntries.title');
  const room = fill ? fillProps(title) : {};

  if (
    today.isError ||
    entries.isError ||
    accounts.isError ||
    categories.isError
  ) {
    return (
      <Tile title={title} {...room}>
        <TileFailed
          retry={() => {
            void today.refetch();
            void entries.refetch();
            void accounts.refetch();
            void categories.refetch();
          }}
        />
      </Tile>
    );
  }
  if (
    today.data === undefined ||
    entries.data === undefined ||
    accounts.data === undefined ||
    categories.data === undefined
  ) {
    return <SkeletonTile />;
  }

  const read = (transactions: typeof entries.data.transactions) =>
    dashboardEntries(
      transactions,
      accounts.data.accounts,
      categories.data.categories,
    );
  return (
    <EntriesPane
      today={today.data}
      rows={read(entries.data.transactions)}
      before={fill ? byDay(read(earlier.data?.transactions ?? [])) : []}
      fill={fill}
    />
  );
}

/** The tile once everything is there, so it can measure its room. */
function EntriesPane({
  today,
  rows,
  before,
  fill,
}: {
  today: TodayView;
  rows: readonly DashboardEntry[];
  before: ReturnType<typeof byDay>;
  fill: boolean;
}) {
  const navigate = useNavigate();
  const ruler = useRef<HTMLDivElement>(null);
  const { width } = useCubes(ruler);
  const title = t('dashboardTiles.todaysEntries.title');
  const yesterday = addDays(today.today, -1);
  // No room is kept for times when no entry in the list has one.
  const timed = [...rows, ...before.flatMap((d) => d.entries)].some(
    (row) => row.time !== null,
  );
  const bills = today.billsPaidToday;
  const spread = today.spreadToday;
  const spent = formatMoney(today.spentToday, 'symbol', locale);
  // What else is in the list, but not in today's spending.
  const others = [
    ...(bills.amountMinor > 0
      ? [
          t('dashboardTiles.todaysEntries.andBills', {
            bills: formatMoney(bills, 'symbol', locale),
          }),
        ]
      : []),
    ...(spread.amountMinor > 0
      ? [
          t('dashboardTiles.todaysEntries.andSpread', {
            spread: formatMoney(spread, 'symbol', locale),
          }),
        ]
      : []),
  ].join('');
  const figures =
    t('dashboardTiles.todaysEntries.subtitle', { count: rows.length, spent }) +
    others;
  // A title bar cuts what does not fit, and an amount is never cut: the
  // figures then have a line of their own. Two cubes of padding at each end.
  const inTitle =
    charsOf(title).length + 1 + charsOf(figures).length <= width - 4;
  const line = (row: DashboardEntry) => (
    <EntryLine
      key={row.id}
      row={row}
      timed={timed}
      onOpen={() => {
        void navigate({ to: '/transactions', search: { entry: row.id } });
      }}
    />
  );

  return (
    <Tile
      title={title}
      subtitle={
        rows.length === 0 ? undefined : inTitle ? figures : String(rows.length)
      }
      bodyClassName="px-0"
      {...(fill
        ? {
            ...fillProps(title),
            more: t('dashboardTiles.todaysEntries.more'),
          }
        : {})}
    >
      <div ref={ruler} />
      {rows.length === 0 || inTitle ? null : (
        <p className="sticky top-0 z-[1] bg-canvas px-pad text-text-muted">
          {t('dashboardTiles.todaysEntries.figures', { spent })}
          {others}
        </p>
      )}
      {rows.length > 0 ? (
        rows.map(line)
      ) : before.length > 0 ? (
        <p className="px-pad text-text-muted">
          {t('dashboardTiles.todaysEntries.empty')}
        </p>
      ) : (
        <EmptyState
          title={t('dashboardTiles.todaysEntries.empty')}
          hint={t('dashboardTiles.todaysEntries.emptyHint')}
        />
      )}
      {before.map(({ day, entries: list }) => (
        <section key={day} aria-label={formatTerminalDay(day, locale)}>
          <h3 className="mt-1 border-t-2 px-pad text-text-muted">
            {day === yesterday
              ? t('dashboardTiles.todaysEntries.yesterday')
              : formatTerminalDay(day, locale)}
          </h3>
          {list.map(line)}
        </section>
      ))}
    </Tile>
  );
}

function EntryLine({
  row,
  timed,
  onOpen,
}: {
  row: DashboardEntry;
  timed: boolean;
  onOpen: () => void;
}) {
  const fresh = useIsFresh(row.id);
  const colour =
    row.style === null ? undefined : seriesNumber(row.style.colour);
  return (
    <Row
      columns={timed ? timedColumns : columns}
      onPress={onOpen}
      className={fresh ? 'row-fresh' : ''}
      cells={[
        ...(timed
          ? [
              <span key="time" className="text-text-muted">
                {row.time}
              </span>,
            ]
          : []),
        row.style?.icon == null ? (
          <IconMoneyDollarCircleLine
            key="icon"
            className="size-4 text-text-muted"
          />
        ) : (
          <CategoryIcon
            key="icon"
            name={row.style.icon}
            {...(colour === undefined ? {} : { color: colour })}
          />
        ),
        // The category wraps out of the one line, and out of sight, before
        // the name gives up a letter: the icon still says it.
        <span
          key="payee"
          title={[row.main, row.detail, row.category]
            .filter((part) => part !== null)
            .join(' · ')}
          className="flex h-6 flex-wrap gap-x-1 overflow-hidden font-ui"
        >
          <span className="max-w-full truncate">
            {row.main}
            {row.detail === null ? null : (
              <span className="text-text-muted"> {row.detail}</span>
            )}
          </span>
          {row.category === null ? null : (
            <span className="text-text-muted">
              {row.detail === null ? '' : '· '}
              {row.category}
            </span>
          )}
        </span>,
        row.amount === null ? null : (
          <Amount
            key="amount"
            amount={row.amount}
            kind={entryAmountKind(row)}
            locale={locale}
          />
        ),
      ]}
    />
  );
}
