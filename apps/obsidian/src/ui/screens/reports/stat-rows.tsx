import { useRef } from 'react';
import { Stats, type Stat } from '@/components/stats';
import { useCubes } from '@/components/use-cubes';
import { useFrameWidth } from '@/components/use-frame-width';
import { statRows, statWidth } from './stat-rows-model.ts';

/** A figure with the text it shows, to measure it by. */
export type MeasuredStat = Stat & Readonly<{ measure: string; sub?: string }>;

/** `Stats` in as many rows as it takes to cut nothing. */
export function StatRows({ stats }: { stats: readonly MeasuredStat[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const { width } = useCubes(ref);
  // A phone takes two to a row (`Stats`), or one when they are long.
  const phone = useFrameWidth() < 600;
  const need = Math.max(
    ...stats.map((s) => statWidth(s.label, s.measure, s.sub, phone)),
  );
  const fit = width === 0 ? stats.length : Math.floor(width / need);
  const rows = statRows(stats.length, phone ? Math.min(2, fit) : fit);
  return (
    <div ref={ref} className="flex flex-col gap-1">
      {rows.map((size, i) => {
        const before = rows.slice(0, i).reduce((sum, n) => sum + n, 0);
        const row = stats.slice(before, before + size);
        return <Stats key={row[0]?.label} stats={row} />;
      })}
    </div>
  );
}
