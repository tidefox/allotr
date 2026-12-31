import type { CSSProperties, ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { IconArrowDownSLine, IconArrowRightSLine } from '@/generated/icons';
import { FRAME_ORDER, hiddenBelow, rowTemplate } from './row-columns.ts';
import type { RowColumn } from './row-columns.ts';

// One line per row (docs/ui.md §4). Cells are matched to columns by
// position. Hidden columns are removed with `display: none` at the frame
// widths where the template drops them, never wrapped.

/** The per-frame templates a `.row-grid` element picks from. */
export function rowTemplates(columns: readonly RowColumn[]): CSSProperties {
  return Object.fromEntries(
    FRAME_ORDER.map((frame) => [
      `--cols-${frame}`,
      rowTemplate(columns, frame),
    ]),
  );
}

export type RowProps = {
  columns: readonly RowColumn[];
  cells: readonly ReactNode[];
  selected?: boolean;
  /** Five cubes tall with a pointer too, for a list whose rows carry a bar. */
  tall?: boolean;
  onPress?: () => void;
  /**
   * Makes the whole row a click target for pointers while its cells keep
   * their own controls (a row cannot be a button around a menu button). A
   * click on a button or link inside is left to it; the keyboard goes
   * through the cell that does the same thing.
   */
  onRowClick?: () => void;
  /**
   * Takes its columns from a parent `.row-grid`, so every row of the list
   * sizes them together; `columns` then only says which ones hide.
   */
  subgrid?: boolean;
  className?: string;
};

/** A list row: hover and selection span the full tile width. */
export function Row({
  columns,
  cells,
  selected = false,
  tall = false,
  onPress,
  onRowClick,
  subgrid = false,
  className,
}: RowProps) {
  const body = (
    <div
      className={cn(
        'tight grid items-center gap-x-2 px-pad',
        subgrid ? 'col-span-full grid-cols-subgrid' : 'row-grid',
        tall ? 'min-h-10' : 'min-h-row',
      )}
      style={subgrid ? undefined : rowTemplates(columns)}
    >
      {columns.map((column, index) => (
        <div
          key={index}
          className={cn('min-w-0 truncate', hiddenBelow(column.from))}
        >
          {cells[index]}
        </div>
      ))}
    </div>
  );
  const interactive = onPress !== undefined || onRowClick !== undefined;
  const classes = cn(
    // `relative` lifts the fill over the edge of a `primary` tile.
    'relative block w-full',
    selected ? 'bg-selection' : interactive && 'press',
    subgrid && 'col-span-full grid grid-cols-subgrid',
    className,
  );
  // `data-selected` lets a list find the open row to scroll it into view.
  const mark = selected || undefined;
  if (onPress === undefined)
    return (
      <div
        className={cn(classes, onRowClick !== undefined && 'cursor-pointer')}
        data-selected={mark}
        onClick={
          onRowClick &&
          ((event) => {
            if (!(event.target as Element).closest('button, a, [role=menu]')) {
              onRowClick();
            }
          })
        }
      >
        {body}
      </div>
    );
  return (
    <button
      type="button"
      data-selected={mark}
      aria-pressed={selected}
      onClick={onPress}
      className={classes}
    >
      {body}
    </button>
  );
}

export type TreeRowProps = RowProps & {
  /** `parent` rows fold; `child` rows show a connector. */
  role: 'parent' | 'child' | 'last-child';
  expanded?: boolean;
  onToggle?: () => void;
  label: string;
};

/**
 * A tree row: a lead column three cubes wide with the fold handle on parents or a
 * `├` / `└` connector on children. Parents are bold. The keyboard model
 * (→ / ← to fold) comes from the React Aria `Tree` the screens wrap rows in.
 */
export function TreeRow({
  role,
  expanded = true,
  onToggle,
  label,
  columns,
  cells,
  ...rest
}: TreeRowProps) {
  const lead =
    role === 'parent' ? (
      <button
        type="button"
        aria-label={label}
        aria-expanded={expanded}
        onClick={onToggle}
        className="press flex h-hit w-6 items-center justify-center text-text-muted hover:text-text"
      >
        {expanded ? (
          <IconArrowDownSLine className="size-4" />
        ) : (
          <IconArrowRightSLine className="size-4" />
        )}
      </button>
    ) : (
      <span aria-hidden="true" className="block w-6 text-center text-outline">
        {role === 'last-child' ? '└' : '├'}
      </span>
    );
  return (
    <Row
      {...rest}
      columns={[{ width: 'calc(var(--u) * 3)' }, ...columns]}
      cells={[
        lead,
        ...cells.map((cell, index) =>
          index === 0 && role === 'parent' ? (
            <strong key="name" className="font-semibold">
              {cell}
            </strong>
          ) : (
            cell
          ),
        ),
      ]}
    />
  );
}
