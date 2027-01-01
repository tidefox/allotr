import { chars } from '@/components/row-columns';
import { addDays, type LocalDate } from '@allotr/shared';
import { queryOptions, skipToken, useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { Amount } from '@/components/amount';
import { SkeletonTile } from '@/components/bars';
import { Tile } from '@/components/layout';
import { Row } from '@/components/row';
import type { RowColumn } from '@/components/row-columns';
import { CategoryIcon, EmptyState } from '@/components/states';
import { formatTerminalDay } from '@/features/today/format';
import { IconMoneyDollarCircleLine } from '@/generated/icons';
import { call } from '@/lib/api';
import { seriesNumber } from '@/lib/category-style';
import { endpoints } from '@/lib/endpoints';
import { formatMoney } from '@/lib/format-money';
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
  const navigate = useNavigate();
  const today = useQuery(todayQuery);
  const entries = useQuery(entriesOnQuery(today.data?.today));
  // Only an addition: the tile works without.
  const earlier = useQuery(earlierQuery(today.data?.today, fill));
  const accounts = useQuery(accountsQuery);
  const categories = useQuery(categoriesQuery);
  const title = t('dashboardTiles.todaysEntries.title');
  const room = fill ? { scroll: title, className: 'min-h-26 flex-1' } : {};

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
  const rows = read(entries.data.transactions);
  const before = fill ? byDay(read(earlier.data?.transactions ?? [])) : [];
  const yesterday = addDays(today.data.today, -1);
  // No room is kept for times when no entry in the list has one.
  const timed = [...rows, ...before.flatMap((d) => d.entries)].some(
    (row) => row.time !== null,
  );
  const bills = today.data.billsPaidToday;
  const spread = today.data.spreadToday;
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
        rows.length === 0
          ? undefined
          : [
              t('dashboardTiles.todaysEntries.subtitle', {
                count: rows.length,
                spent: formatMoney(today.data.spentToday, 'symbol', locale),
              }),
              // What else is in the list, but not in today's spending.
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
            ].join('')
      }
      bodyClassName="px-0"
      {...room}
    >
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
  const colour =
    row.style === null ? undefined : seriesNumber(row.style.colour);
  return (
    <Row
      columns={timed ? timedColumns : columns}
      onPress={onOpen}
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
        <span key="payee" className="font-ui">
          {row.main}
          {row.detail === null ? null : (
            <span className="text-text-muted"> {row.detail}</span>
          )}
          {row.category === null ? null : (
            <span className="text-text-muted">
              {row.detail === null ? ' ' : ' · '}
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
