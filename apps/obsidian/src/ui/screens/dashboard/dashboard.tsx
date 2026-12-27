import { Grid } from '@/components/layout';
import { useFrameWidth } from '@/components/use-frame-width';
import { BudgetSheets } from '@/screens/budget/sheets/budget-sheets';
import { BudgetsTile } from './tiles/budgets.tsx';
import { CycleAllocationTile } from './tiles/cycle-allocation.tsx';
import { EmergencyFundTile } from './tiles/emergency-fund.tsx';
import { NeedsAttentionTile } from './tiles/needs-attention.tsx';
import { NetWorthTile } from './tiles/net-worth.tsx';
import { NextSevenDaysTile } from './tiles/next-seven-days.tsx';
import { PoolsTile } from './tiles/pools.tsx';
import { ThisCycleTile } from './tiles/this-cycle.tsx';
import { TodaysEntriesTile } from './tiles/todays-entries.tsx';

// The Dashboard (docs/ui.md §6): default tile order and sizes, no layout
// editor yet. Every figure comes from the server. The order is by what the
// user acts on: the daily number, what needs attention, what was logged
// today, the budgets and the week ahead, then the cycle's allocation and
// the slower figures. On a phone the cycle chart comes after the budgets, so
// what to act on is in view without scrolling.
export function Dashboard() {
  const compact = useFrameWidth() < 600;
  return (
    <>
      <Grid className="min-h-full">
        {compact ? null : <ThisCycleTile />}
        <NeedsAttentionTile />
        <TodaysEntriesTile />
        <BudgetsTile />
        {compact ? <ThisCycleTile /> : null}
        <NextSevenDaysTile />
        <CycleAllocationTile />
        <PoolsTile />
        <EmergencyFundTile />
        <NetWorthTile />
      </Grid>
      <BudgetSheets />
    </>
  );
}
