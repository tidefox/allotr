import type { Money, PoolKind, TodayView } from '@allotr/shared';
import { useQuery } from '@tanstack/react-query';
import { Link, useLocation } from '@tanstack/react-router';
import { useRef, type ComponentType, type ReactNode } from 'react';
import { Bar, Skeleton, seriesText } from '@/components/bars';
import { Button } from '@/components/buttons';
import { Figure, PixelAmount } from '@/components/pixels';
import { useCubes } from '@/components/use-cubes';
import { useFrameWidth } from '@/components/use-frame-width';
import { formatTerminalDay } from '@/features/today/format';
import {
  categoryIconComponents,
  IconSafe2Line,
  IconWallet3Line,
  type IconProps,
} from '@/generated/icons';
import { poolsQuery } from '@/lib/budgets';
import { formatMoney } from '@/lib/format-money';
import { todayQuery } from '@/lib/ledger';
import { cn } from '@/lib/utils';
import { t } from '@/messages/t';
import { poolRows, type PoolRow } from '@/screens/dashboard/tiles/pools-model';
import { useCommandState } from './command/store.ts';
import {
  barFraction,
  cycleDays,
  phonePoolRows,
  phonePoolsStack,
  poolGrid,
  yesterdayChange,
} from './summary-math.ts';

// The summary bar (docs/ui.md §3), eleven cubes tall. Priority order, left to
// right: left today, the on-budget total, the pools, then the payday where
// there is room (≥ 1000). Every figure is one the server sent; the bars are
// display ratios of same-currency server figures (ADR 0030), and the payday
// counts days from dates.
//
// Phone: left today and the on-budget total share the first row. The pools
// follow on the Dashboard only and wrap: nothing in the shell scrolls
// sideways, because that swipe opens Obsidian's sidebars.

const locale = 'en';

const paneClass =
  'press flex h-[calc(var(--u)*11)] min-w-0 flex-1 basis-0 flex-col bg-canvas px-pad py-1';

const money = (amount: Money) =>
  formatMoney(amount, 'symbol', locale).replace('-', '−');

/**
 * What fits beside a label, on its right. A part without room wraps out of
 * the clipped line and is dropped whole, the last one first.
 */
function Extras({ children }: { children: readonly ReactNode[] }) {
  return (
    <span className="flex h-6 min-w-0 flex-1 flex-wrap justify-end gap-x-2 overflow-hidden text-text-muted">
      <span className="h-6 w-0" />
      {children.map((part, index) => (
        <span key={index} className="whitespace-nowrap">
          {part}
        </span>
      ))}
    </span>
  );
}

function LeftToday({ data }: { data: TodayView }) {
  // While an entry is typed in the log panel, what it would leave.
  const { preview } = useCommandState();
  const left = preview?.after ?? data.leftToday;
  const change = yesterdayChange(data.allowanceChange);
  const over = left.amountMinor < 0;
  // An answer to an earlier version of the entry is not shown as final.
  const stale = preview?.stale === true;
  const tone = stale
    ? 'text-text-muted'
    : over
      ? 'text-negative'
      : 'text-positive';
  const title = [
    t('shell.summary.leftTodayTitle', {
      left: money(data.leftToday),
      allowance: money(data.todayAllowance),
    }),
    ...(change === null
      ? []
      : [
          t(
            change.up
              ? 'shell.summary.fromYesterdayUp'
              : 'shell.summary.fromYesterdayDown',
            { amount: money(change.amount) },
          ),
        ]),
  ].join(' · ');
  const extras =
    preview !== null
      ? [t('shell.summary.was', { amount: money(preview.before) })]
      : [
          // First, as what has no room is dropped from the end.
          ...(change === null
            ? []
            : [
                <span
                  key="change"
                  className={change.up ? 'text-positive' : 'text-negative'}
                >
                  {change.up ? '↑' : '↓'} {money(change.amount)}
                </span>,
              ]),
          t('shell.summary.allowance', { amount: money(data.todayAllowance) }),
          t('shell.summary.spent', { amount: money(data.spentToday) }),
          ...(data.spreadToday.amountMinor === 0
            ? []
            : [t('shell.summary.spread', { amount: money(data.spreadToday) })]),
        ];
  return (
    <Link
      to="/"
      title={title}
      className={cn(
        paneClass,
        'edge grow-[1.4] compact:grow-[1.25]',
        over ? '[--edge:var(--negative)]' : '[--edge:var(--positive)]',
      )}
    >
      {/* The figure follows its label for a screen reader; the extras sit
          beside the label. */}
      <span className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2">
        <span className={cn('truncate font-semibold', tone)}>
          {t('shell.summary.leftToday')}
        </span>
        <span className="col-span-2 row-start-2 min-w-0">
          <PixelAmount
            amount={left}
            locale={locale}
            className={tone}
            // At once while an entry is typed: it changes with every key.
            turns={preview === null}
          />
        </span>
        <span className="col-start-2 row-start-1 flex min-w-0">
          <Extras>{extras}</Extras>
        </span>
      </span>
      <Bar
        value={barFraction(left.amountMinor, data.todayAllowance.amountMinor)}
        before={
          preview === null
            ? undefined
            : barFraction(
                preview.before.amountMinor,
                data.todayAllowance.amountMinor,
              )
        }
        label={t('shell.summary.leftTodayBar')}
        fillClassName={stale ? 'bg-text-muted' : 'bg-positive'}
        className="mt-2"
      />
    </Link>
  );
}

const poolIcon: Record<PoolKind, ComponentType<IconProps>> = {
  spending: IconWallet3Line,
  savings: IconSafe2Line,
};

/**
 * A pool: its name gives way, its balance never does. `stacked` puts the name
 * over the balance, and drops the icon where the name needs its room.
 */
function PoolCell({
  row,
  stacked = false,
  icon = true,
}: {
  row: PoolRow;
  stacked?: boolean;
  icon?: boolean;
}) {
  // Looked up, not built by a call, so that it is plainly a fixed component.
  const Icon =
    row.icon === null ? poolIcon[row.kind] : categoryIconComponents[row.icon];
  const amount = money(row.balance);
  return (
    <Link
      to="/budget/$sub"
      params={{ sub: 'pools' }}
      title={row.name}
      aria-label={t(
        row.checked ? 'shell.summary.poolCounts' : 'shell.summary.pool',
        { name: row.name, amount },
      )}
      className={cn(
        'press flex h-full min-w-0 bg-canvas',
        stacked
          ? 'flex-col justify-center px-1.5'
          : 'items-center gap-2 px-pad',
      )}
    >
      <span
        className={cn(
          'flex min-w-0 items-center',
          stacked && !icon ? 'gap-1' : 'gap-2',
        )}
      >
        {icon ? (
          <Icon className={cn('size-4 shrink-0', seriesText[row.color])} />
        ) : null}
        <span className="min-w-0 truncate font-ui">{row.name}</span>
        {row.checked ? (
          <span aria-hidden="true" className="size-2 shrink-0 bg-positive" />
        ) : null}
      </span>
      <span
        className={cn(
          'shrink-0 whitespace-nowrap',
          !stacked && 'ml-auto',
          !row.checked && 'text-text-muted',
        )}
      >
        {amount}
      </span>
    </Link>
  );
}

function Pools() {
  const { pathname } = useLocation();
  const compact = useFrameWidth() < 600;
  const pools = useQuery({ ...poolsQuery });
  const rows = poolRows(pools.data?.pools ?? []);
  if (rows.length === 0) return null;
  return compact ? (
    <PhonePools rows={rows} hidden={pathname !== '/'} />
  ) : (
    <PoolPane rows={rows} />
  );
}

/**
 * One row of up to four pools (docs/ui.md §2.4). More than four, or amounts
 * too wide for that, take lines of two, or of one when an amount is long.
 */
function PhonePools({
  rows,
  hidden,
}: {
  rows: readonly PoolRow[];
  /** Away from the Dashboard. */
  hidden: boolean;
}) {
  const list = useRef<HTMLUListElement>(null);
  const { width } = useCubes(list);
  const amounts = rows.map((row) => money(row.balance));
  const stacked = phonePoolsStack(amounts, width);
  const whole = phonePoolRows(amounts);
  return (
    <ul
      ref={list}
      aria-label={t('shell.summary.pools')}
      className={cn(
        'min-w-0 basis-full gap-1',
        stacked ? 'auto-cols-fr grid-flow-col' : 'grid-cols-2',
        hidden ? 'hidden' : 'grid',
      )}
    >
      {rows.map((row, index) => (
        <li
          key={row.id}
          className={cn(
            'min-w-0',
            stacked ? 'h-14' : 'h-8',
            !stacked && whole[index] === true && 'col-span-2',
          )}
        >
          <PoolCell
            row={row}
            stacked={stacked}
            icon={!stacked || rows.length < 4}
          />
        </li>
      ))}
    </ul>
  );
}

function PoolPane({ rows }: { rows: readonly PoolRow[] }) {
  const list = useRef<HTMLUListElement>(null);
  const { width } = useCubes(list);
  const grid = poolGrid(rows.length, width);
  return (
    <ul
      ref={list}
      aria-label={t('shell.summary.pools')}
      className={cn(
        'grid min-w-0 flex-1 basis-0 grid-flow-col bg-canvas',
        rows.length > 3 && 'wide:grow-[1.8]',
      )}
      style={{
        gridTemplateRows: `repeat(${String(grid.rows)}, minmax(0, 1fr))`,
        gridTemplateColumns: `repeat(${String(grid.columns)}, minmax(0, 1fr))`,
      }}
    >
      {rows.slice(0, grid.shown).map((row) => (
        <li key={row.id} className="min-w-0">
          <PoolCell row={row} />
        </li>
      ))}
      {grid.shown === rows.length ? null : (
        <li className="min-w-0">
          <Link
            to="/budget/$sub"
            params={{ sub: 'pools' }}
            className="press flex h-full items-center px-pad text-text-muted"
          >
            <span className="truncate">
              {t('shell.summary.morePools', {
                count: rows.length - grid.shown,
              })}
            </span>
          </Link>
        </li>
      )}
    </ul>
  );
}

function OnBudget({ data }: { data: TodayView }) {
  return (
    <Link
      to="/accounts/$sub"
      params={{ sub: 'on-budget' }}
      title={t('shell.summary.onBudgetSub', {
        start: money(data.allocation.start),
        reserved: money(data.reservedBills),
        free: money(data.available),
      })}
      className={cn(paneClass, 'wide:grow-[1.1]')}
    >
      {/* Where the whole label has no room (15 characters are 9em), a
          shorter one shows; the link stays named in full. */}
      <span className="@container truncate text-text-muted">
        <span className="@max-[9em]:sr-only">
          {t('shell.summary.onBudget')}
        </span>
        <span aria-hidden="true" className="hidden @max-[9em]:inline">
          {t('shell.summary.onBudgetShort')}
        </span>
      </span>
      <Figure text={money(data.onBudget)} />
      <Bar
        value={barFraction(
          data.onBudget.amountMinor,
          data.allocation.start.amountMinor,
        )}
        label={t('shell.summary.onBudgetBar')}
        className="mt-2"
      />
    </Link>
  );
}

function Payday({ data }: { data: TodayView }) {
  const { length } = cycleDays(data.cycle.openedOn, data.today, data.cycleEnd);
  return (
    <Link
      to="/reports/$sub"
      params={{ sub: 'calendar' }}
      className={cn(paneClass, 'grow-[0.8] narrow:hidden')}
    >
      <span className="flex gap-2">
        <span className="text-text-muted">{t('shell.summary.payday')}</span>
        <Extras>{[formatTerminalDay(data.cycleEnd, locale)]}</Extras>
      </span>
      {data.overdue ? (
        <span className="truncate leading-10 text-negative">
          {t('shell.summary.overdue')}
        </span>
      ) : (
        <Figure
          text={t('shell.summary.paydayDays', { count: data.daysLeft })}
        />
      )}
      <Bar
        value={barFraction(data.daysLeft, length)}
        label={t('shell.summary.paydayBar')}
        className="mt-2"
      />
    </Link>
  );
}

export function SummaryBar() {
  const today = useQuery({ ...todayQuery });
  const data = today.data;

  return (
    <section
      aria-label={t('shell.slots.summary')}
      data-slot="summary"
      className="flex min-w-0 flex-wrap gap-1 medium:col-start-2 medium:row-start-1 medium:h-topbar medium:flex-nowrap"
    >
      {today.isError ? (
        <div
          role="alert"
          className="flex flex-1 items-center gap-2 bg-canvas px-pad py-2"
        >
          <span className="text-negative">{t('shell.summary.loadFailed')}</span>
          <Button onPress={() => void today.refetch()}>
            {t('shell.summary.retry')}
          </Button>
        </div>
      ) : data === undefined ? (
        <div
          aria-busy="true"
          className="flex h-[calc(var(--u)*11)] w-full flex-col justify-center gap-2 bg-canvas px-pad"
        >
          <Skeleton width="calc(var(--u) * 14)" />
          <Skeleton width="calc(var(--u) * 24)" height="calc(var(--u) * 4)" />
        </div>
      ) : (
        <>
          <LeftToday data={data} />
          <OnBudget data={data} />
          <Pools />
          <Payday data={data} />
        </>
      )}
    </section>
  );
}
