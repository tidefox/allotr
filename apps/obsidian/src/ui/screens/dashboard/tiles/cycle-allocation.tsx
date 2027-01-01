import { useQuery } from '@tanstack/react-query';
import { Allocation } from '@/charts/allocation';
import { SkeletonTile } from '@/components/bars';
import { Button } from '@/components/buttons';
import { Tile, type TileSpan } from '@/components/layout';
import { EmptyState } from '@/components/states';
import { useFrameWidth } from '@/components/use-frame-width';
import { formatMoney } from '@/lib/format-money';
import { todayQuery } from '@/lib/ledger';
import { openBudgetSheet } from '@/screens/budget/sheets/store';
import { t } from '@/messages/t';
import { TileFailed } from './tile-failed.tsx';
import { allocationSegments } from './cycle-allocation.ts';

export function CycleAllocationTile({ span = 1 }: { span?: TileSpan }) {
  const width = useFrameWidth();
  const today = useQuery(todayQuery);
  const data = today.data;
  const title = t('dashboardTiles.allocation.title');
  if (today.isError) {
    return (
      <Tile title={title} span={span}>
        <TileFailed
          retry={() => {
            void today.refetch();
          }}
        />
      </Tile>
    );
  }
  if (data === undefined) return <SkeletonTile span={span} />;
  const { allocation } = data;
  const from = t('dashboardTiles.allocation.subtitle', {
    paycheck: formatMoney(allocation.paycheck, 'symbol', 'en'),
    carried: formatMoney(allocation.carried, 'symbol', 'en'),
  });
  // A title bar cuts what does not fit, and an amount is never cut.
  // Below 1000 px long amounts may not fit there, so the line wraps below.
  const below = span === 1 || width < 1000;
  return (
    <Tile
      title={title}
      subtitle={below ? undefined : from}
      actions={
        <Button
          onPress={() => {
            openBudgetSheet('payday');
          }}
        >
          {t('dashboardTiles.allocation.planPayday')}
        </Button>
      }
      span={span}
    >
      {allocation.start.amountMinor <= 0 ? (
        <EmptyState
          title={t('dashboardTiles.allocation.emptyTitle')}
          hint={t('dashboardTiles.allocation.emptyHint')}
        />
      ) : (
        <>
          <Allocation
            segments={allocationSegments(allocation, {
              paidBills: t('dashboardTiles.allocation.paidBills'),
              savings: t('dashboardTiles.allocation.savings'),
              savingsKept: t('dashboardTiles.allocation.savingsKept'),
              savingsSpent: t('dashboardTiles.allocation.savingsSpent'),
              spent: t('dashboardTiles.allocation.spent'),
              other: t('dashboardTiles.allocation.other'),
              adjustments: t('dashboardTiles.allocation.adjustments'),
              reserved: t('dashboardTiles.allocation.reserved'),
              owed: t('dashboardTiles.allocation.owed'),
              free: t('dashboardTiles.allocation.free'),
            })}
            left={{ amount: data.onBudget, of: allocation.start }}
            label={title}
            leftLabel={t('dashboardTiles.allocation.left')}
            ofLabel={t('dashboardTiles.allocation.of')}
          />
          {below ? <p className="text-text-muted">{from}</p> : null}
        </>
      )}
    </Tile>
  );
}
