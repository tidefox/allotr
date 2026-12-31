import { useQuery } from '@tanstack/react-query';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
} from 'react';
import type { AccountView, Money } from '@allotr/shared';
import { Amount } from '@/components/amount';
import { Bar, seriesText } from '@/components/bars';
import { Glyph } from '@/components/glyph';
import { MenuButton, MenuItem } from '@/components/menu';
import { Row } from '@/components/row';
import { chars, amountTrack, type RowColumn } from '@/components/row-columns';
import { Sparkline } from '@/charts/sparkline';
import type { ChartColor } from '@/charts/chart';
import { formatTerminalDate } from '@/features/today/format';
import {
  IconArrowDownSLine,
  IconArrowRightSLine,
  IconBankCardLine,
  IconMore2Line,
  IconWallet3Line,
  type IconProps,
} from '@/generated/icons';
import { useRevealSelected } from '@/lib/auto-select';
import { accountHistoryQuery } from '@/lib/ledger';
import { formatMoney } from '@/lib/format-money';
import { glyph } from '@/lib/pool-style';
import { sparkPoints } from '@/lib/spark-points';
import { cn } from '@/lib/utils';
import { t } from '@/messages/t';
import {
  CREDIT_GROUP,
  NO_POOL_GROUP,
  type AccountGroup,
} from './accounts-model.ts';
import { charsOf } from '@/lib/chars';

const locale = 'en';

export type RowAction =
  'reconcile' | 'transfer' | 'rename' | 'move' | 'archive';

/**
 * Name, balance line, last reconciled date (from 1000 px), balance and menu;
 * a group's header uses the same columns. The balance column is as wide as
 * the widest balance of the list, so every column lines up.
 */
function rowColumns(balance: number, header = false): readonly RowColumn[] {
  return [
    {
      width: 'minmax(0, 1fr)',
      at: {
        medium: `minmax(${chars(22)}, 1fr)`,
        wide: `minmax(${chars(22)}, 1fr)`,
      },
    },
    {
      width: `minmax(0, ${chars(8)})`,
      at: { medium: 'minmax(0, 1fr)', wide: 'minmax(0, 1fr)' },
      // A phone gives a group's own words the room of its bar.
      ...(header ? { from: 'medium' as const } : {}),
    },
    { width: chars(12), from: 'wide' },
    { width: amountTrack(Math.max(9, balance) + 1) },
    { width: 'calc(var(--u) * 3)' },
  ];
}

/** The characters of the widest balance shown. */
function balanceWidth(groups: readonly AccountGroup[]): number {
  const shown = groups.flatMap((group) => [
    ...(group.balance === null ? [] : [group.balance]),
    ...group.accounts.map((account) => account.balance),
  ]);
  return shown.reduce(
    (n, m) => Math.max(n, charsOf(formatMoney(m, 'symbol', locale)).length),
    0,
  );
}

/** One cube that says how things stand: it counts today, or needs a look. */
export function Mark({ tone }: { tone: 'positive' | 'warning' }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-block size-2 shrink-0',
        tone === 'positive' ? 'bg-positive' : 'bg-warning',
      )}
    />
  );
}

/** True once the element has been on screen; history loads only then. */
function useSeen<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (el === null || seen) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setSeen(true);
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, [seen]);
  return [ref, seen] as const;
}

/** A debt's line is `negative`; otherwise the pool's colour. */
export function lineColour(
  balance: Money,
  colour: AccountGroup['color'],
): ChartColor {
  if (balance.amountMinor < 0) return 'negative';
  return colour ?? 'series-1';
}

function Trend({
  account,
  color,
}: {
  account: AccountView;
  color: ChartColor;
}) {
  const [ref, seen] = useSeen<HTMLDivElement>();
  const history = useQuery({
    ...accountHistoryQuery(account.id),
    enabled: seen,
  });
  const points =
    history.data === undefined ? [] : sparkPoints(history.data.points);
  return (
    <div ref={ref} className="min-h-6">
      {points.length < 2 ? null : (
        <Sparkline
          points={points}
          color={color}
          label={t('accountsScreen.list.sparkline', { name: account.name })}
        />
      )}
    </div>
  );
}

/** A balance on the right, `negative` while it is below zero. */
function Balance({ amount }: { amount: Money }) {
  return (
    <span
      className={cn(
        'block text-right',
        amount.amountMinor < 0 && 'text-negative',
      )}
    >
      <Amount amount={amount} locale={locale} />
    </span>
  );
}

/** The account's own icon when stored, else its kind's. */
export function accountIcon(account: AccountView): ComponentType<IconProps> {
  return glyph(
    account.icon,
    account.kind === 'liability' ? IconBankCardLine : IconWallet3Line,
  );
}

/** `accountIcon` as an element, decorative. */
export function AccountIcon({
  account,
  className,
}: {
  account: AccountView;
  className?: string;
}) {
  return (
    <Glyph
      icon={account.icon}
      fallback={
        account.kind === 'liability' ? IconBankCardLine : IconWallet3Line
      }
      aria-hidden="true"
      className={className}
    />
  );
}

function AccountRow({
  account,
  color,
  columns,
  selected,
  onSelect,
  onAction,
}: {
  account: AccountView;
  color: AccountGroup['color'];
  columns: readonly RowColumn[];
  selected: boolean;
  onSelect: (id: string) => void;
  onAction: (action: RowAction, account: AccountView) => void;
}) {
  const colour = account.colour ?? color;
  return (
    <Row
      selected={selected}
      onRowClick={() => {
        onSelect(account.id);
      }}
      tall
      columns={columns}
      cells={[
        <button
          key="name"
          type="button"
          aria-current={selected ? 'true' : undefined}
          onClick={() => {
            onSelect(account.id);
          }}
          className="flex h-full min-h-hit w-full min-w-0 items-center gap-2 text-left"
        >
          <AccountIcon
            account={account}
            className={cn(
              'size-4 shrink-0',
              colour === null
                ? 'text-text-muted'
                : colour === 'negative'
                  ? 'text-negative'
                  : seriesText[colour],
            )}
          />
          <span data-name="" className="min-w-0 truncate font-ui">
            {account.name}
          </span>
          {account.reconcileDue ? (
            <>
              <Mark tone="warning" />
              <span className="sr-only">
                {t('accountsScreen.list.reconcileDue')}
              </span>
            </>
          ) : null}
        </button>,
        <Trend
          key="trend"
          account={account}
          color={lineColour(account.balance, colour)}
        />,
        <span key="date" className="block text-right text-text-muted">
          {account.lastReconciledOn === null ? (
            t('accountsScreen.list.notReconciled')
          ) : (
            <>
              <span className="sr-only">
                {t('accountsScreen.list.reconciled')}{' '}
              </span>
              {formatTerminalDate(account.lastReconciledOn, locale)}
            </>
          )}
        </span>,
        <Balance key="balance" amount={account.balance} />,
        <MenuButton
          key="menu"
          variant="icon"
          icon={IconMore2Line}
          label={t('accountsScreen.list.actionsOf', { name: account.name })}
          title={account.name}
        >
          <MenuItem
            id="reconcile"
            label={t('accountsScreen.menu.reconcile')}
            onAction={() => {
              onAction('reconcile', account);
            }}
          />
          <MenuItem
            id="transfer"
            label={t('accountsScreen.menu.transfer')}
            onAction={() => {
              onAction('transfer', account);
            }}
          />
          <MenuItem
            id="rename"
            label={t('accountsScreen.menu.rename')}
            onAction={() => {
              onAction('rename', account);
            }}
          />
          <MenuItem
            id="move"
            label={t('accountsScreen.menu.move')}
            onAction={() => {
              onAction('move', account);
            }}
          />
          <MenuItem
            id="archive"
            label={t('accountsScreen.menu.archive')}
            onAction={() => {
              onAction('archive', account);
            }}
          />
        </MenuButton>,
      ]}
    />
  );
}

function groupName(group: AccountGroup): string {
  if (group.id === CREDIT_GROUP) return t('accountsScreen.list.credit');
  if (group.id === NO_POOL_GROUP) return t('accountsScreen.list.noPool');
  return group.name ?? '';
}

/** `counts toward today`, `off-budget` or `owed` after a group's name. */
function GroupNote({ group }: { group: AccountGroup }) {
  if (group.kind === 'credit')
    return (
      <>
        {group.limit == null || group.limit.amountMinor <= 0
          ? t('accountsScreen.list.owed')
          : t('accountsScreen.list.owedLimit', {
              limit: formatMoney(group.limit, 'symbol', locale),
            })}
      </>
    );
  if (group.counts)
    return (
      <>
        <Mark tone="positive" /> {t('accountsScreen.list.daily')}
      </>
    );
  return <>{t('accountsScreen.list.offBudget')}</>;
}

/** One line per group: what it is, its total, and the fold. */
function GroupHeader({
  group,
  columns,
  open,
  onToggle,
}: {
  group: AccountGroup;
  columns: readonly RowColumn[];
  open: boolean;
  onToggle: () => void;
}) {
  const name = groupName(group);
  const Fold = open ? IconArrowDownSLine : IconArrowRightSLine;
  return (
    <div
      className="press relative cursor-pointer"
      // The whole line folds for a pointer; the keyboard has the button.
      onClick={onToggle}
    >
      <Row
        columns={columns}
        cells={[
          <button
            key="name"
            type="button"
            aria-label={t('accountsScreen.list.fold', { name })}
            aria-expanded={open}
            className="block min-h-hit w-full truncate text-left font-ui"
          >
            <b className="font-semibold">{name}</b>{' '}
            <span className="text-text-muted">
              <GroupNote group={group} />
            </span>
          </button>,
          group.cycleFraction === null ? null : (
            <Bar
              key="bar"
              value={group.cycleFraction}
              label={t('accountsScreen.list.cycleLeft', { name })}
            />
          ),
          null,
          group.balance === null ? null : (
            <Balance key="balance" amount={group.balance} />
          ),
          <Fold
            key="fold"
            aria-hidden="true"
            className="mx-auto block size-4 text-text-muted"
          />,
        ]}
      />
    </div>
  );
}

/** Pools, then credit, each folding over its accounts. */
export function AccountList({
  groups,
  selectedId,
  onSelect,
  onAction,
}: {
  groups: readonly AccountGroup[];
  selectedId: string | undefined;
  onSelect: (id: string) => void;
  onAction: (action: RowAction, account: AccountView) => void;
}) {
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const root = useRef<HTMLDivElement>(null);
  const [columns, headerColumns] = useMemo(() => {
    const balance = balanceWidth(groups);
    return [rowColumns(balance), rowColumns(balance, true)];
  }, [groups]);
  useRevealSelected(root, selectedId);
  const toggle = (id: string) => {
    setFolded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  return (
    <div ref={root}>
      {groups.map((group) => {
        const open = !folded.has(group.id);
        return (
          // A thin `chrome` line keeps a group apart from the one before.
          <section
            key={group.id}
            aria-label={groupName(group)}
            className="border-t-2"
          >
            <GroupHeader
              group={group}
              columns={headerColumns}
              open={open}
              onToggle={() => {
                toggle(group.id);
              }}
            />
            {open
              ? group.accounts.map((account) => (
                  <AccountRow
                    key={account.id}
                    account={account}
                    color={group.color}
                    columns={columns}
                    selected={account.id === selectedId}
                    onSelect={onSelect}
                    onAction={onAction}
                  />
                ))
              : null}
          </section>
        );
      })}
    </div>
  );
}
