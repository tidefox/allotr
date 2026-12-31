import { ButtonLink } from '@/components/button-link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { PoolKind } from '@allotr/shared';
import type { ComponentType } from 'react';
import { ToggleButton } from 'react-aria-components';
import { Amount } from '@/components/amount';
import { ShareBar, SkeletonTile, seriesText } from '@/components/bars';
import { Glyph } from '@/components/glyph';
import { Tile } from '@/components/layout';
import { Row } from '@/components/row';
import { amountTrack, type RowColumn } from '@/components/row-columns';
import { EmptyState } from '@/components/states';
import {
  IconCheckboxBlankLine,
  IconCheckboxLine,
  IconSafe2Line,
  IconWallet3Line,
  type IconProps,
} from '@/generated/icons';
import { poolQueryKeys, poolsQuery, updatePool } from '@/lib/budgets';
import { formatMoney } from '@/lib/format-money';
import { todayQuery } from '@/lib/ledger';
import { cn } from '@/lib/utils';
import { t } from '@/messages/t';
import { poolRows, type PoolRow } from './pools-model.ts';
import { TileFailed } from './tile-failed.tsx';

const locale = 'en';

function useToggleDaily() {
  const queryClient = useQueryClient();
  return useMutation({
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
}

const columns: readonly RowColumn[] = [
  { width: 'calc(var(--u) * 2)' },
  { width: 'minmax(0, 1fr)' },
  { width: 'auto' },
  { width: amountTrack(11) },
];

const poolIcon: Record<PoolKind, ComponentType<IconProps>> = {
  spending: IconWallet3Line,
  savings: IconSafe2Line,
};

function PoolLine({
  row,
  onToggle,
  failed,
}: {
  row: PoolRow;
  onToggle: (checked: boolean) => void;
  failed: boolean;
}) {
  return (
    <>
      <Row
        columns={columns}
        cells={[
          <Glyph
            key="i"
            icon={row.icon}
            fallback={poolIcon[row.kind]}
            className={cn('size-4', seriesText[row.color])}
          />,
          <span
            key="n"
            className={cn('font-ui', row.checked && 'font-semibold')}
          >
            {row.name}
          </span>,
          <ToggleButton
            key="c"
            isSelected={row.checked}
            isDisabled={row.fixed}
            onChange={onToggle}
            aria-label={t(
              row.fixed
                ? 'dashboardTiles.pools.countsFixed'
                : 'dashboardTiles.pools.counts',
              { name: row.name },
            )}
            className="press flex h-hit items-center gap-2 text-text-muted disabled:cursor-not-allowed"
          >
            {({ isSelected }) => (
              <>
                {isSelected ? (
                  <IconCheckboxLine className="size-4 text-primary" />
                ) : (
                  <IconCheckboxBlankLine className="size-4 text-primary" />
                )}
                <span aria-hidden="true">
                  {t('dashboardTiles.pools.daily')}
                </span>
              </>
            )}
          </ToggleButton>,
          <span
            key="b"
            className={cn('block text-right', row.checked && 'font-semibold')}
          >
            <Amount amount={row.balance} locale={locale} />
          </span>,
        ]}
      />
      {failed ? (
        <p role="alert" className="px-pad text-negative">
          {t('dashboardTiles.pools.saveFailed', { name: row.name })}
        </p>
      ) : null}
    </>
  );
}

export function PoolsTile() {
  const pools = useQuery(poolsQuery);
  const today = useQuery(todayQuery);
  const toggle = useToggleDaily();
  const rows = pools.data === undefined ? [] : poolRows(pools.data.pools);

  return (
    <Tile
      title={t('dashboardTiles.pools.title')}
      subtitle={
        today.data === undefined
          ? undefined
          : t('dashboardTiles.pools.subtitle', {
              amount: formatMoney(today.data.onBudget, 'symbol', locale),
            })
      }
      actions={
        <ButtonLink to="/budget/$sub" params={{ sub: 'pools' }}>
          {t('dashboardTiles.pools.manage')}
        </ButtonLink>
      }
      bodyClassName="px-0 pb-3"
    >
      {pools.isError ? (
        <TileFailed
          retry={() => {
            void pools.refetch();
          }}
        />
      ) : pools.data === undefined ? (
        <SkeletonTile />
      ) : rows.length === 0 ? (
        <EmptyState
          title={t('dashboardTiles.pools.empty')}
          hint={t('dashboardTiles.pools.emptyHint')}
        />
      ) : (
        <>
          {rows.map((row) => (
            <PoolLine
              key={row.id}
              row={row}
              failed={toggle.isError && toggle.variables.id === row.id}
              onToggle={(checked) => {
                toggle.mutate({ id: row.id, checked });
              }}
            />
          ))}
          <div className="px-pad">
            <ShareBar
              label={t('dashboardTiles.pools.share')}
              segments={rows.map((r) => ({
                id: r.id,
                label: r.name,
                fraction: r.shareBp / 10_000,
                shareBp: r.shareBp,
                color: r.color,
              }))}
              className="mt-1"
            />
          </div>
        </>
      )}
    </Tile>
  );
}
