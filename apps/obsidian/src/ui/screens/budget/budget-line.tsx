import type { ReactNode } from 'react';
import type { Money } from '@allotr/shared';
import { Amount } from '@/components/amount';
import { Bar } from '@/components/bars';
import { isNearLimit } from '@/components/cubes';
import { Row } from '@/components/row';
import { amountTrack, type RowColumn } from '@/components/row-columns';
import { CategoryIcon } from '@/components/states';
import {
  IconArrowDownSLine,
  IconArrowRightSLine,
  IconCoinsLine,
} from '@/generated/icons';
import { cn } from '@/lib/utils';
import { t } from '@/messages/t';
import type { BudgetRow } from '@/screens/dashboard/tiles/budgets';

// One budget in the tree (the locked design's budget row), shared by the
// dashboard's budgets tile and the budgets sub-tab: fold handle or tree
// line, icon, name, bar with the even-pace tick, spent and left. Every figure
// is the server's.

/**
 * Lead, icon, name, bar, spent, left. Left is the figure to act on, so a
 * phone keeps it and drops spent; spent comes back from 600 px, in front of
 * left.
 */
export const budgetLineColumns: readonly RowColumn[] = [
  { width: 'calc(var(--u) * 3)' },
  { width: 'calc(var(--u) * 2)' },
  { width: 'minmax(5rem, 1.6fr)' },
  { width: 'minmax(2.25rem, 1.4fr)' },
  { width: amountTrack(11), from: 'medium' },
  { width: amountTrack(11) },
];

/**
 * The columns of a list that sizes them over all its rows: the name takes the
 * free room up to the longest one before the bar does, and the amounts no more
 * than the longest of them.
 *
 * A subgrid row takes its side padding out of the edge columns, so the lead
 * adds it and the others are as wide as their content.
 */
export const fittedLineColumns: readonly RowColumn[] = [
  { width: 'calc(1.5rem + var(--pad))' },
  { width: 'max-content' },
  { width: 'minmax(5rem, max-content)' },
  { width: 'minmax(2.25rem, 1fr)' },
  { width: 'max-content', from: 'medium' },
  { width: 'max-content' },
];

/** The columns a line has: lead is column 0 and spent column 4. */
export function lineColumns<T>(
  list: readonly T[],
  showLead: boolean,
  showSpent: boolean,
): T[] {
  return list.filter((_, i) => (showLead || i !== 0) && (showSpent || i !== 4));
}

export function BudgetLine({
  row,
  pace,
  expanded,
  onToggle,
  foldLabel,
  setAsideLabel,
  barLabel,
  columns = budgetLineColumns,
  subgrid = false,
  showSpent = true,
  showLead = true,
  planned,
  selected = false,
  onSelect,
  aside,
  className,
}: {
  row: BudgetRow;
  pace: number | undefined;
  expanded: boolean;
  onToggle: () => void;
  foldLabel: string;
  /** The word after a set-aside budget's name; left out under a heading that says it. */
  setAsideLabel?: string | undefined;
  barLabel: string;
  columns?: readonly RowColumn[];
  /** The columns come from the list around the line (`Row` `subgrid`). */
  subgrid?: boolean;
  /** False in a narrow tile, where spent has no room beside left. */
  showSpent?: boolean;
  /** False when no row folds or hangs off a parent: the icon then leads. */
  showLead?: boolean;
  /** Written after spent on a wide frame: `$247.55 of $380.00`. */
  planned?: Money | undefined;
  selected?: boolean;
  /** Opens the budget: the whole row for a pointer, its name for the keyboard. */
  onSelect?: (() => void) | undefined;
  /** A control after the name, such as `+` on a parent with no budget. */
  aside?: ReactNode;
  className?: string | undefined;
}) {
  const parent = row.role === 'parent';
  const lead = parent ? (
    <button
      type="button"
      aria-expanded={expanded}
      aria-label={foldLabel}
      onClick={onToggle}
      className="press flex size-hit items-center justify-center text-text-muted"
    >
      {expanded ? (
        <IconArrowDownSLine className="size-4" />
      ) : (
        <IconArrowRightSLine className="size-4" />
      )}
    </button>
  ) : (
    <span aria-hidden="true" className="block w-6 text-center text-outline">
      {row.role === 'child' ? '├' : row.role === 'last-child' ? '└' : ''}
    </span>
  );
  const overLeft = row.left.amountMinor < 0;
  // The word after the name wraps out of the one line, and out of sight,
  // before the name gives up a letter.
  const name = (
    <span className="flex h-hit min-w-0 flex-wrap overflow-hidden">
      <span data-name="" className="h-hit max-w-full content-center truncate">
        {row.name}
      </span>
      {row.setAside && setAsideLabel !== undefined && setAsideLabel !== '' ? (
        <span className="h-hit content-center pl-2 font-normal whitespace-nowrap text-text-muted">
          {setAsideLabel}
        </span>
      ) : null}
    </span>
  );
  const cells: ReactNode[] = [
    lead,
    row.icon === null ? (
      <IconCoinsLine key="i" className="size-4 text-text-muted" />
    ) : (
      <CategoryIcon key="i" name={row.icon} color={row.colour} />
    ),
    onSelect === undefined ? (
      <span key="n" className="flex items-center font-ui">
        {name}
        {aside}
      </span>
    ) : (
      <button
        key="n"
        type="button"
        aria-pressed={selected}
        onClick={onSelect}
        className="flex h-hit w-full min-w-0 text-left font-ui"
      >
        {name}
      </button>
    ),
    // Room for the pace tick, which reaches half a cube past the track; a
    // row cell clips what overflows it.
    <div key="b" className="py-1">
      <Bar
        value={row.fraction}
        over={row.over}
        near={!row.over && isNearLimit(row.fraction)}
        pace={row.setAside ? undefined : pace}
        label={barLabel}
      />
    </div>,
    <span
      key="s"
      className={cn(
        'block text-right',
        row.over ? 'text-negative' : 'text-text-muted',
      )}
    >
      <Amount amount={row.spent} />
      {planned === undefined ? null : (
        <span className="text-text-muted narrow:hidden">
          {' '}
          {t('budgetBudgets.tree.of')} <Amount amount={planned} />
        </span>
      )}
    </span>,
    // The figure to act on: heavier than spent.
    <span
      key="l"
      className={cn(
        'block text-right font-semibold',
        overLeft && 'text-negative',
      )}
    >
      <Amount amount={row.left} />
    </span>,
  ];
  return (
    <Row
      columns={lineColumns(columns, showLead, showSpent)}
      cells={lineColumns(cells, showLead, showSpent)}
      subgrid={subgrid}
      selected={selected}
      {...(onSelect === undefined ? {} : { onRowClick: onSelect })}
      // A parent row is bold throughout, as the locked design's `.r.parent`.
      className={cn(parent && 'font-semibold', className)}
    />
  );
}
