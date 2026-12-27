import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { ToggleButton } from 'react-aria-components';
import type { AccountView } from '@allotr/shared';
import { Sparkline } from '@/charts/sparkline';
import { Amount } from '@/components/amount';
import { Bar, SkeletonTile, type SeriesColor } from '@/components/bars';
import { Button } from '@/components/buttons';
import { FormMessage } from '@/components/form-message';
import { Grid, Stack, Tile } from '@/components/layout';
import { MenuButton, MenuItem } from '@/components/menu';
import { Figure } from '@/components/pixels';
import { Row } from '@/components/row';
import type { RowColumn } from '@/components/row-columns';
import { EmptyState } from '@/components/states';
import {
  IconCheckboxBlankLine,
  IconCheckboxLine,
  IconMore2Line,
} from '@/generated/icons';
import { poolQueryKeys, poolsQuery, updatePool } from '@/lib/budgets';
import { formatMoney } from '@/lib/format-money';
import { accountHistoryQuery, accountsQuery, todayQuery } from '@/lib/ledger';
import { errorMessage } from '@/lib/problem';
import { sparkPoints } from '@/lib/spark-points';
import { cn } from '@/lib/utils';
import { t } from '@/messages/t';
import { AccountIcon } from '../accounts/account-list.tsx';
import { NewAccountSheet } from '../accounts/new-account-sheet.tsx';
import { Formula } from '../dashboard/tiles/this-cycle.tsx';
import { moneyTrack } from './columns.ts';
import { MoveMoneySheet } from './move-money-sheet.tsx';
import { PoolSheet } from './pool-sheet.tsx';
import { poolTiles, type PoolTile } from './pools-model.ts';
import { StripAdd } from './strip-add.tsx';

const locale = 'en';
const money = (amount: Parameters<typeof formatMoney>[0]) =>
  formatMoney(amount, 'symbol', locale).replace('-', '−');

type Open =
  | Readonly<{ sheet: 'new' }>
  | Readonly<{ sheet: 'account' }>
  | Readonly<{ sheet: 'edit' | 'move'; pool: PoolTile }>;

// Budget · pools (docs/ui.md §6): one tile per pool, then how the daily
// number works. Switching a pool changes what counts toward the daily
// number; the server refuses it for the Budget pool (409 pool_fixed).
export function PoolsTab() {
  const queryClient = useQueryClient();
  const pools = useQuery(poolsQuery);
  const accounts = useQuery(accountsQuery);
  const today = useQuery(todayQuery);
  const navigate = useNavigate();
  const [open, setOpen] = useState<Open | null>(null);
  const toggle = useMutation({
    mutationFn: ({ id, checked }: { id: string; checked: boolean }) =>
      updatePool(id, { countsTowardDaily: checked }),
    onSettled: async () => {
      await Promise.all(
        poolQueryKeys.map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      );
    },
  });
  const close = () => {
    setOpen(null);
  };

  if (pools.isError || accounts.isError) {
    return (
      <Stack className="min-h-full">
        <Tile title={t('budgetPools.title')}>
          <div role="alert" className="flex items-center gap-2">
            <span className="text-negative">{t('budgetPools.failed')}</span>
            <Button
              onPress={() => {
                void pools.refetch();
                void accounts.refetch();
              }}
            >
              {t('budgetPools.retry')}
            </Button>
          </div>
        </Tile>
      </Stack>
    );
  }
  if (pools.data === undefined || accounts.data === undefined) {
    return (
      <Grid columns={2} className="min-h-full">
        <SkeletonTile rows={4} />
        <SkeletonTile rows={4} />
      </Grid>
    );
  }
  const tiles = poolTiles(pools.data.pools, accounts.data.accounts);
  // One track for every pool, so the balances line up down the screen.
  const balances = moneyTrack(
    tiles.flatMap((tile) => tile.accounts.map((a) => a.balance)),
  );
  return (
    <>
      <StripAdd
        label={t('budgetPools.addLabel')}
        text={t('budgetPools.add')}
        onPress={() => {
          setOpen({ sheet: 'new' });
        }}
      />
      <Stack className="min-h-full">
        <Grid columns={2}>
          {tiles.length === 0 ? (
            <Tile
              title={t('budgetPools.title')}
              span="full"
              bodyClassName="px-0"
            >
              <EmptyState
                title={t('budgetPools.empty')}
                hint={t('budgetPools.emptyHint')}
              />
            </Tile>
          ) : (
            tiles.map((pool, index) => (
              <PoolCard
                key={pool.id}
                pool={pool}
                balances={balances}
                className={cn(
                  // An odd last pool fills its row.
                  tiles.length % 2 === 1 &&
                    index === tiles.length - 1 &&
                    'cols2:col-span-2',
                )}
                failed={
                  toggle.isError && toggle.variables.id === pool.id
                    ? errorMessage(toggle.error)
                    : null
                }
                onToggle={(checked) => {
                  toggle.mutate({ id: pool.id, checked });
                }}
                onOpen={setOpen}
              />
            ))
          )}
        </Grid>
        <Tile title={t('budgetPools.how')}>
          {today.data === undefined ? null : (
            <Formula
              figures={today.data}
              daysLeft={today.data.daysLeft}
              className="mt-0 border-t-0 pt-0 compact:mt-0 compact:block compact:pt-0 compact:[&>span]:inline compact:[&>span]:whitespace-normal"
            />
          )}
        </Tile>
      </Stack>
      {open === null ? null : open.sheet === 'account' ? (
        <NewAccountSheet
          onClose={close}
          onCreated={(account) => {
            close();
            void navigate({ to: '/accounts', search: { account: account.id } });
          }}
        />
      ) : open.sheet === 'new' ? (
        <PoolSheet onClose={close} />
      ) : open.sheet === 'edit' ? (
        <PoolSheet
          pool={{
            id: open.pool.id,
            name: open.pool.name,
            colour: open.pool.storedColour,
            icon: open.pool.storedIcon,
          }}
          onClose={close}
        />
      ) : (
        <MoveMoneySheet
          title={t('budgetMove.moveTitle')}
          ends={{ outOf: open.pool.accounts.map((a) => a.id) }}
          onClose={close}
        />
      )}
    </>
  );
}

function PoolCard({
  pool,
  balances,
  className,
  failed,
  onToggle,
  onOpen,
}: {
  pool: PoolTile;
  /** The track of the balances, shared by every pool. */
  balances: string;
  className: string;
  failed: string | null;
  onToggle: (checked: boolean) => void;
  onOpen: (open: Open) => void;
}) {
  const navigate = useNavigate();
  const columns: readonly RowColumn[] = [
    { width: '1rem' },
    { width: 'minmax(0, 1fr)' },
    { width: '9ch' },
    { width: balances },
  ];
  return (
    <Tile
      title={pool.name}
      primary={pool.checked}
      className={className}
      actions={
        <>
          {pool.accounts.length === 0 ? null : (
            <Button
              aria-label={t('budgetPools.moveOf', { name: pool.name })}
              onPress={() => {
                onOpen({ sheet: 'move', pool });
              }}
            >
              {t('budgetPools.move')}
            </Button>
          )}
          <MenuButton
            variant="icon"
            icon={IconMore2Line}
            label={t('budgetPools.actionsOf', { name: pool.name })}
            title={pool.name}
          >
            <MenuItem
              id="edit"
              label={t('budgetPools.edit')}
              onAction={() => {
                onOpen({ sheet: 'edit', pool });
              }}
            />
            <MenuItem
              id="account"
              label={t('budgetPools.addAccount')}
              onAction={() => {
                onOpen({ sheet: 'account' });
              }}
            />
          </MenuButton>
        </>
      }
    >
      <Figure text={money(pool.balance)} />
      {pool.cycle === null ? null : (
        <>
          <Bar
            value={pool.cycle.fraction}
            label={t('budgetPools.leftLabel', { name: pool.name })}
            className="my-1"
          />
          <p className="text-text-muted">
            {t('budgetPools.left', {
              left: money(pool.cycle.left),
              start: money(pool.cycle.start),
            })}
          </p>
        </>
      )}
      <div className="-mx-pad mt-1">
        <DailyToggle pool={pool} onChange={onToggle} />
      </div>
      <FormMessage
        message={
          failed === null
            ? null
            : t('budgetPools.saveFailed', { name: pool.name, reason: failed })
        }
      />
      {pool.accounts.length === 0 ? (
        <p className="font-ui text-text-muted">{t('budgetPools.noAccounts')}</p>
      ) : (
        <ul className="-mx-pad mt-1">
          {pool.accounts.map((account) => (
            <li key={account.id}>
              <Row
                columns={columns}
                onPress={() => {
                  void navigate({
                    to: '/accounts',
                    search: { account: account.id },
                  });
                }}
                cells={[
                  <AccountIcon
                    key="i"
                    account={account}
                    className="size-4 text-text-muted"
                  />,
                  <span key="n" className="block text-left font-ui">
                    {account.name}
                  </span>,
                  <Trend key="t" account={account} color={pool.color} />,
                  <Amount
                    key="a"
                    amount={account.balance}
                    className={cn(
                      'block text-right',
                      account.balance.amountMinor < 0 && 'text-negative',
                    )}
                  />,
                ]}
              />
            </li>
          ))}
        </ul>
      )}
    </Tile>
  );
}

/** `☑ counts toward daily`: the pool's own switch. */
function DailyToggle({
  pool,
  onChange,
}: {
  pool: PoolTile;
  onChange: (checked: boolean) => void;
}) {
  return (
    <ToggleButton
      isSelected={pool.checked}
      isDisabled={pool.fixed}
      onChange={onChange}
      aria-label={t(
        pool.fixed ? 'budgetPools.dailyFixedLabel' : 'budgetPools.dailyLabel',
        { name: pool.name },
      )}
      className="press flex min-h-hit w-full items-center gap-2 px-pad text-left whitespace-nowrap disabled:cursor-not-allowed disabled:text-text-muted"
    >
      {({ isSelected }) => {
        const Icon = isSelected ? IconCheckboxLine : IconCheckboxBlankLine;
        return (
          <>
            <Icon
              className={cn('size-4', !pool.fixed && 'text-primary')}
              aria-hidden="true"
            />
            {t('budgetPools.counts')}
          </>
        );
      }}
    </ToggleButton>
  );
}

function Trend({
  account,
  color,
}: {
  account: AccountView;
  color: SeriesColor;
}) {
  const history = useQuery(accountHistoryQuery(account.id));
  const points =
    history.data === undefined ? [] : sparkPoints(history.data.points);
  return (
    <div className="h-4">
      {points.length < 2 ? null : (
        <Sparkline
          points={points}
          color={account.balance.amountMinor < 0 ? 'negative' : color}
          label={t('budgetPools.sparkline', { name: account.name })}
          className="h-4"
        />
      )}
    </div>
  );
}
