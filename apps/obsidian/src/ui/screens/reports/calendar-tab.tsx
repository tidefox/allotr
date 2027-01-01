import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { ToggleButton } from 'react-aria-components';
import { localDate, type LocalDate } from '@allotr/shared';
import { Amount } from '@/components/amount';
import { SkeletonTile } from '@/components/bars';
import { Button } from '@/components/buttons';
import { Split, Stack, Tile, Toolbar } from '@/components/layout';
import { Row } from '@/components/row';
import type { RowColumn } from '@/components/row-columns';
import { CategoryIcon } from '@/components/states';
import { CalendarGrid } from '@/charts/calendar-grid';
import { monthRange, shiftMonth } from '@/features/calendar/model';
import {
  formatDay,
  formatLongDay,
  formatTerminalDay,
} from '@/features/today/format';
import {
  IconArrowLeftSLine,
  IconArrowRightSLine,
  IconBillLine,
  IconHandCoinLine,
  IconMoneyDollarCircleLine,
  IconTableLine,
  IconWallet3Line,
} from '@/generated/icons';
import { seriesNumber } from '@/lib/category-style';
import {
  accountsQuery,
  calendarQuery,
  categoriesQuery,
  entriesOnQuery,
} from '@/lib/ledger';
import { billsQuery } from '@/lib/settings';
import { t } from '@/messages/t';
import {
  dashboardEntries,
  entryAmountKind,
} from '../dashboard/tiles/todays-entries-model.ts';
import {
  dayItems,
  defaultPick,
  findDay,
  formatMonth,
  inMonth,
  monthOf,
  weekdayNames,
  type DayItem,
} from './calendar-model.ts';
import { useReportRange } from './use-report-range.ts';

const locale = 'en';
const NONE = localDate('2000-01-01');

// The layer switch (`tog`): two bordered segments, each its own toggle.
const layerClass =
  'inline-flex h-hit items-center bg-card px-2 text-text hover:bg-card-raised selected:bg-primary selected:font-semibold selected:text-on-primary';

const columns: readonly RowColumn[] = [
  { width: 'calc(var(--u) * 2)' },
  { width: 'minmax(0, 1fr)' },
  { width: 'auto' },
];

function itemKind(item: DayItem): string {
  switch (item.type) {
    case 'payday':
      return t('reportsCalendar.day.payday');
    case 'bill':
      return item.paid
        ? t('reportsCalendar.day.billPaid')
        : t('reportsCalendar.day.bill');
    case 'iou':
      return item.direction === 'owed-to-me'
        ? t('reportsCalendar.day.iouOwedToMe')
        : t('reportsCalendar.day.iouOwedByMe');
  }
}

function itemName(item: DayItem): string {
  switch (item.type) {
    case 'payday':
      return t('reportsCalendar.day.paydayName');
    case 'bill':
      return item.name === '' ? t('reportsCalendar.day.bill') : item.name;
    case 'iou':
      return item.person;
  }
}

// Reports · calendar (docs/ui.md §6): the layer switch, the month grid and
// the picked day's entries, bills and dues. Spending, heat and marks are the
// server's (`/v1/reports/calendar`). It opens on today's month and steps
// from the tile; the period menu does not apply here.
export function CalendarTab() {
  const { today } = useReportRange();
  const navigate = useNavigate();
  const [showHeat, setShowHeat] = useState(true);
  const [showDue, setShowDue] = useState(true);
  const [asTable, setAsTable] = useState(false);
  const { day: asked } = useSearch({ strict: false });
  // The month and day the user stepped to, from the one a link asked for.
  const [stepped, setStepped] = useState<{
    month: string;
    picked: LocalDate | null;
  } | null>(
    asked === undefined ? null : { month: monthOf(asked), picked: asked },
  );

  const month =
    stepped?.month ?? (today === undefined ? undefined : monthOf(today));
  const span = month === undefined ? undefined : monthRange(month);

  const calendar = useQuery({
    ...calendarQuery(span?.from ?? NONE, span?.to ?? NONE),
    enabled: span !== undefined,
  });
  const bills = useQuery(billsQuery);
  const accounts = useQuery(accountsQuery);
  const categories = useQuery(categoriesQuery);

  const pickedRaw =
    stepped !== null && stepped.month === month ? stepped.picked : null;
  const picked: LocalDate | undefined =
    month === undefined || today === undefined
      ? undefined
      : pickedRaw !== null && inMonth(pickedRaw, month)
        ? pickedRaw
        : defaultPick(month, today);
  const entries = useQuery(entriesOnQuery(picked));

  const step = (delta: -1 | 1) => {
    if (span === undefined) return;
    setStepped({ month: shiftMonth(span, delta).month, picked: null });
  };
  const pick = (date: LocalDate) => {
    if (month === undefined) return;
    setStepped({ month, picked: date });
  };

  if (calendar.isError) {
    return (
      <Stack className="min-h-full">
        <LayerBar
          showHeat={showHeat}
          setShowHeat={setShowHeat}
          showDue={showDue}
          setShowDue={setShowDue}
        />
        <Tile title={t('reportsCalendar.title')}>
          <div role="alert" className="flex items-center gap-2 py-2">
            <span className="text-negative">{t('reportsCalendar.failed')}</span>
            <Button
              onPress={() => {
                void calendar.refetch();
              }}
            >
              {t('reportsCalendar.retry')}
            </Button>
          </div>
        </Tile>
      </Stack>
    );
  }
  if (
    span === undefined ||
    month === undefined ||
    today === undefined ||
    picked === undefined ||
    calendar.data === undefined
  ) {
    return (
      <Stack className="min-h-full">
        <LayerBar
          showHeat={showHeat}
          setShowHeat={setShowHeat}
          showDue={showDue}
          setShowDue={setShowDue}
        />
        <SkeletonTile rows={6} />
      </Stack>
    );
  }

  const billNames = new Map(
    (bills.data?.bills ?? []).map((b) => [b.id, b.name]),
  );
  const day = findDay(calendar.data.days, picked);
  const items = dayItems(day, billNames);
  const rows =
    entries.data === undefined ||
    accounts.data === undefined ||
    categories.data === undefined
      ? []
      : dashboardEntries(
          entries.data.transactions,
          accounts.data.accounts,
          categories.data.categories,
        );
  const listLoading =
    entries.data === undefined &&
    !entries.isError &&
    accounts.data === undefined;

  return (
    <Stack className="min-h-full">
      <LayerBar
        showHeat={showHeat}
        setShowHeat={setShowHeat}
        showDue={showDue}
        setShowDue={setShowDue}
      />
      <Split
        even
        list={
          <Tile
            title={formatMonth(month, locale).toLocaleLowerCase(locale)}
            className="h-full"
            actions={
              <>
                <Button
                  icon={IconArrowLeftSLine}
                  aria-label={t('reportsCalendar.month.previous')}
                  onPress={() => {
                    step(-1);
                  }}
                />
                <Button
                  icon={IconArrowRightSLine}
                  aria-label={t('reportsCalendar.month.next')}
                  onPress={() => {
                    step(1);
                  }}
                />
                <Button
                  icon={IconTableLine}
                  aria-pressed={asTable}
                  onPress={() => {
                    setAsTable((on) => !on);
                  }}
                >
                  {asTable
                    ? t('reportsCalendar.grid')
                    : t('reportsCalendar.table')}
                </Button>
              </>
            }
          >
            <CalendarGrid
              month={span}
              days={calendar.data.days}
              today={today}
              picked={picked}
              onPick={pick}
              showHeat={showHeat}
              showDue={showDue}
              view={asTable ? 'table' : 'grid'}
              weekdays={weekdayNames(locale).map((d) =>
                d.toLocaleLowerCase(locale),
              )}
              headers={{
                date: t('reportsCalendar.headers.date'),
                spent: t('reportsCalendar.headers.spent'),
                due: t('reportsCalendar.headers.due'),
              }}
              dateLabel={(date) => formatLongDay(date, locale)}
              tableDate={(date) => formatTerminalDay(date, locale)}
              billNames={billNames}
              paydayText={{
                long: t('reportsCalendar.day.payday'),
                short: t('reportsCalendar.day.paydayShort'),
              }}
              markNames={{
                b: t('reportsCalendar.marks.b'),
                i: t('reportsCalendar.marks.i'),
                $: t('reportsCalendar.marks.$'),
                o: t('reportsCalendar.marks.o'),
              }}
              locale={locale}
            />
            <p className="hidden pt-1 text-text-muted compact:block">
              {t('reportsCalendar.layers.note')}
            </p>
          </Tile>
        }
        detail={
          listLoading ? (
            <SkeletonTile rows={3} />
          ) : (
            <Tile
              title={formatDay(picked, locale).toLocaleLowerCase(locale)}
              className="h-full"
              bodyClassName="px-0 pb-0"
            >
              {rows.length === 0 && items.length === 0 ? (
                <div className="flex min-h-row items-center px-pad text-text-muted">
                  {t('reportsCalendar.day.nothing')}
                </div>
              ) : (
                <div>
                  {rows.map((row) => {
                    const colour =
                      row.style === null
                        ? undefined
                        : seriesNumber(row.style.colour);
                    return (
                      <Row
                        key={row.id}
                        columns={columns}
                        onPress={() => {
                          void navigate({
                            to: '/transactions',
                            search: { entry: row.id },
                          });
                        }}
                        cells={[
                          row.style?.icon == null ? (
                            <IconMoneyDollarCircleLine
                              key="i"
                              className="size-4 text-text-muted"
                            />
                          ) : (
                            <CategoryIcon
                              key="i"
                              name={row.style.icon}
                              {...(colour === undefined
                                ? {}
                                : { color: colour })}
                            />
                          ),
                          <span key="n" className="font-sans">
                            {row.title}
                            {row.detail === null ? null : (
                              <span className="text-text-muted">
                                {' '}
                                {row.detail}
                              </span>
                            )}
                          </span>,
                          row.amount === null ? null : (
                            <span key="a" className="block text-right">
                              <Amount
                                amount={row.amount}
                                kind={entryAmountKind(row)}
                                locale={locale}
                              />
                            </span>
                          ),
                        ]}
                      />
                    );
                  })}
                  {items.map((item) => (
                    <Row
                      key={item.key}
                      columns={columns}
                      cells={[
                        itemIcon(item),
                        <span key="n" className="font-sans">
                          {itemName(item)}
                          <span className="text-text-muted">
                            {' · '}
                            {itemKind(item)}
                          </span>
                        </span>,
                        item.type === 'payday' ? null : (
                          <span key="a" className="block text-right">
                            <Amount amount={item.amount} locale={locale} />
                          </span>
                        ),
                      ]}
                    />
                  ))}
                </div>
              )}
            </Tile>
          )
        }
      />
    </Stack>
  );
}

function itemIcon(item: DayItem) {
  const className = 'size-4 text-text-muted';
  switch (item.type) {
    case 'payday':
      return <IconMoneyDollarCircleLine key="i" className={className} />;
    case 'bill':
      return <IconBillLine key="i" className={className} />;
    case 'iou':
      return <IconHandCoinLine key="i" className={className} />;
  }
}

/**
 * The toolbar (`toolbar`): the two layers and what the marks mean.
 */
function LayerBar({
  showHeat,
  setShowHeat,
  showDue,
  setShowDue,
}: {
  showHeat: boolean;
  setShowHeat: (on: boolean) => void;
  showDue: boolean;
  setShowDue: (on: boolean) => void;
}) {
  return (
    <Toolbar>
      <span
        role="group"
        aria-label={t('reportsCalendar.layers.label')}
        className="tight inline-flex gap-1"
      >
        <ToggleButton
          isSelected={showHeat}
          onChange={setShowHeat}
          className={layerClass}
        >
          {t('reportsCalendar.layers.heat')}
        </ToggleButton>
        <ToggleButton
          isSelected={showDue}
          onChange={setShowDue}
          className={layerClass}
        >
          {t('reportsCalendar.layers.due')}
        </ToggleButton>
      </span>
      {showDue ? <Legend /> : null}
      {/* A phone says it under the month. */}
      <span className="compact:hidden">{t('reportsCalendar.layers.note')}</span>
    </Toolbar>
  );
}

/** The icons the cells mark their days with, in words. */
function Legend() {
  const marks = [
    { icon: IconBillLine, name: t('reportsCalendar.marks.b') },
    { icon: IconHandCoinLine, name: t('reportsCalendar.marks.i') },
    { icon: IconWallet3Line, name: t('reportsCalendar.marks.o') },
  ];
  return (
    <span className="flex flex-wrap gap-x-3">
      {marks.map(({ icon: Icon, name }) => (
        <span key={name} className="inline-flex items-center gap-1">
          <Icon className="size-3.5" />
          {name}
        </span>
      ))}
    </span>
  );
}
