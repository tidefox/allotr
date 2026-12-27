import { useRef } from 'react';
import { useCubes } from '@/components/use-cubes';
import { cn } from '@/lib/utils';
import type { ChartColor } from './chart.tsx';
import { domainOf } from './chart-model.ts';
import { CubeField } from './cube-field.tsx';
import { areaCubes } from './cube-plot.ts';
import type { Point } from './math.ts';

/**
 * A balance over time in half cubes, with no axes: a row is too low for whole
 * ones to show a shape. At least two cubes tall.
 */
export function Sparkline({
  points,
  color = 'series-1',
  label,
  className,
}: {
  points: readonly Point[];
  color?: ChartColor;
  /** The summary read by assistive tech, for example "Balance, last 30 days". */
  label: string;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const { width, height, size } = useCubes(ref);
  const columns = width * 2;
  const rows = height * 2;
  const { edge, body } = areaCubes(
    points,
    domainOf(points.map((p) => p.x)),
    domainOf(points.map((p) => p.y)),
    columns,
    rows,
  );
  return (
    <div
      ref={ref}
      role="img"
      aria-label={label}
      className={cn('relative h-6 w-full', className, 'min-h-4')}
    >
      <CubeField
        columns={columns}
        rows={rows}
        size={size / 2}
        field={false}
        layers={[
          { id: 'body', fill: 'var(--outline-variant)', blocks: body },
          { id: 'edge', fill: `var(--${color})`, blocks: edge },
        ]}
      />
    </div>
  );
}
