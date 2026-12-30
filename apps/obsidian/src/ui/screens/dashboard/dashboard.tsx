import { useLayoutEffect, useRef, useState } from 'react';
import { Grid } from '@/components/layout';
import { cubeSize } from '@/components/use-cubes';
import { useFrameWidth } from '@/components/use-frame-width';
import { BudgetSheets } from '@/screens/budget/sheets/budget-sheets';
import { firstScreen } from './first-screen.ts';
import { BudgetsTile } from './tiles/budgets.tsx';
import { CycleAllocationTile } from './tiles/cycle-allocation.tsx';
import { EmergencyFundTile } from './tiles/emergency-fund.tsx';
import { NeedsAttentionTile } from './tiles/needs-attention.tsx';
import { NetWorthTile } from './tiles/net-worth.tsx';
import { NextSevenDaysTile } from './tiles/next-seven-days.tsx';
import { PoolsTile } from './tiles/pools.tsx';
import { ThisCycleTile } from './tiles/this-cycle.tsx';
import { TodaysEntriesTile } from './tiles/todays-entries.tsx';

// The Dashboard (docs/ui.md §6): fixed tiles, no layout editor yet. Every
// figure comes from the server. The order is by what the user acts on: the
// daily number, what needs attention, what was logged today, the budgets and
// the week ahead, then the cycle's allocation and the slower figures. On a
// phone the cycle comes after the budgets, so what to act on is in view
// without scrolling.
export function Dashboard() {
  const width = useFrameWidth();
  return (
    <>
      {width >= 1100 ? <Wide /> : <Narrow width={width} />}
      <BudgetSheets />
    </>
  );
}

/** One column, or two from 720 px: tiles as tall as they need. */
function Narrow({ width }: { width: number }) {
  const phone = width < 600;
  return (
    <div className="flex min-h-full flex-col gap-1">
      <Grid columns={2}>
        {phone ? null : <ThisCycleTile />}
        {/* Attention and entries: a pair, or all of it for the one there is. */}
        <div className="contents cols2:col-span-2 cols2:flex cols2:gap-1 cols2:[&>*]:flex-1 cols2:[&>*]:basis-0">
          <NeedsAttentionTile />
          <TodaysEntriesTile />
        </div>
        <BudgetsTile />
        {phone ? <ThisCycleTile /> : null}
        <NextSevenDaysTile />
        <CycleAllocationTile span={2} />
        <PoolsTile />
        <EmergencyFundTile />
      </Grid>
      {/* In a tall window the last one takes what is left: its plot grows. */}
      <div className="grid flex-1">
        <NetWorthTile span={2} />
      </div>
    </div>
  );
}

const row = 'grid min-h-0 grid-cols-3 gap-1';

/**
 * Three columns. The cycle and the day beside it take the height that is
 * left: of the whole dashboard when everything fits, else of the first two
 * rows, so the third starts below the fold and scrolling is worth it.
 */
function Wide() {
  const top = useRef<HTMLDivElement>(null);
  const middle = useRef<HTMLDivElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number>();
  useLayoutEffect(() => {
    const pane = top.current?.parentElement;
    const [second, third] = [middle.current, bottom.current];
    if (pane == null || second === null || third === null) return;
    const measure = () => {
      setHeight(
        firstScreen({
          pane: pane.clientHeight,
          second: second.offsetHeight,
          third: third.offsetHeight,
          cube: cubeSize(pane),
        }),
      );
    };
    measure();
    const sizes = new ResizeObserver(measure);
    for (const el of [pane, second, third]) sizes.observe(el);
    return () => {
      sizes.disconnect();
    };
  }, []);
  return (
    <>
      <div ref={top} className="flex flex-col gap-1" style={{ height }}>
        <div className={`${row} flex-1 grid-rows-[minmax(0,1fr)]`}>
          <ThisCycleTile fill />
          <div className="flex min-h-0 min-w-0 flex-col gap-1">
            <NeedsAttentionTile fill />
            <TodaysEntriesTile fill />
          </div>
        </div>
        <div ref={middle} className={`${row} shrink-0`}>
          <BudgetsTile />
          <NextSevenDaysTile />
          <CycleAllocationTile />
        </div>
      </div>
      <div ref={bottom} className={`${row} mt-1`}>
        <PoolsTile />
        <EmergencyFundTile />
        <NetWorthTile />
      </div>
    </>
  );
}
