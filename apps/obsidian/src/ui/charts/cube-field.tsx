import type { CSSProperties } from 'react';
import { useFill } from '@/components/first-look';
import { cn } from '@/lib/utils';
import type { Block } from './cube-plot.ts';

export type CubeLayer = Readonly<{
  id: string;
  /** A CSS colour: a role, or an opaque mix of two. */
  fill: string;
  blocks: readonly Block[];
  /**
   * `plot` rises with the others of its kind as the page first appears;
   * `added` comes in by itself, each time its `id` is new.
   */
  motion?: 'plot' | 'added';
}>;

/** A row of cubes at a time, 12 ms each, and never longer than `--dur-data`. */
const RISE_MS = 12;

/**
 * Whole cubes, drawn: the unlit field and the layers over it, first to last,
 * with 1 px joints cut out. A plot of hundreds of cubes is a few paths.
 */
export function CubeField({
  columns,
  rows,
  size,
  layers,
  field = true,
}: {
  columns: number;
  rows: number;
  /** One cube in CSS px. */
  size: number;
  layers: readonly CubeLayer[];
  /** Draw the unlit cubes behind the layers. */
  field?: boolean;
}) {
  const { fills, look } = useFill();
  const width = columns * size;
  const height = rows * size;
  if (width <= 0 || height <= 0) return null;
  const path = (blocks: readonly Block[]) =>
    blocks
      .map(
        ([column, row, wide, tall]) =>
          `M${String(column * size)} ${String((rows - row - tall) * size)}h${String(wide * size)}v${String(tall * size)}h${String(-wide * size)}z`,
      )
      .join('');
  const draw = ({ id, fill, blocks, motion }: CubeLayer) =>
    blocks.length === 0 ? null : (
      <path
        key={id}
        d={path(blocks)}
        className={cn(motion === 'added' && 'cubes-added')}
        style={{ fill }}
      />
    );
  const rising = layers.filter((layer) => layer.motion === 'plot');
  const risen = Math.max(
    1,
    ...rising.flatMap((l) => l.blocks.map(([, row, , tall]) => row + tall)),
  );
  // The joints are holes, so the cubes sit on a selected row as well.
  const joints = (side: 'right' | 'bottom') =>
    `repeating-linear-gradient(to ${side}, #000 0 ${String(size - 1)}px, #0000 0 ${String(size)}px)`;
  return (
    <svg
      aria-hidden="true"
      width={width}
      height={height}
      shapeRendering="crispEdges"
      className="absolute bottom-0 left-0 block"
      style={{
        maskImage: `${joints('right')}, ${joints('bottom')}`,
        maskComposite: 'intersect',
      }}
    >
      {field ? (
        <rect
          width={width}
          height={height}
          style={{ fill: 'var(--chart-field)' }}
        />
      ) : null}
      {layers.filter((layer) => layer.motion === undefined).map(draw)}
      {rising.length === 0 ? null : (
        <g
          key={look}
          className={cn(fills && 'cubes-rising')}
          style={
            {
              '--dur-rise': `min(${String(risen * RISE_MS)}ms, var(--dur-data))`,
              '--steps': `steps(${String(risen)}, end)`,
            } as CSSProperties
          }
        >
          {rising.map(draw)}
        </g>
      )}
      {layers.filter((layer) => layer.motion === 'added').map(draw)}
    </svg>
  );
}
