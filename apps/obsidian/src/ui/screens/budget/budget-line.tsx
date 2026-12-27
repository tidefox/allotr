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
  { width: '1.5rem' },
  { width: '1rem' },
  { width: 'minmax(5rem, 1.6fr)' },
  { width: 'minmax(2.25rem, 1.4fr)' },
  { width: amountTrack(11), from: 'medium' },
  { width: amountTrack(11) },
];

export function BudgetLine({
  row,
  pace,
  expanded,
  onToggle,
  foldLabel,
  setAsideLabel,
  barLabel,
  columns = budgetLineColumns,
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
  const name = (
    <>
      <span data-name="">{row.name}</span>
      {row.setAside && setAsideLabel !== undefined ? (
        <span className="font-normal text-text-muted"> {setAsideLabel}</span>
      ) : null}
    </>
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
        <span className="min-w-0 truncate">{name}</span>
        {aside}
      </span>
    ) : (
      <button
        key="n"
        type="button"
        aria-pressed={selected}
        onClick={onSelect}
        className="block h-hit w-full truncate text-left font-ui"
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
  // Lead is column 0 and spent column 4.
  const kept = <T,>(list: readonly T[]) =>
    list.filter((_, i) => (showLead || i !== 0) && (showSpent || i !== 4));
  return (
    <Row
      columns={kept(columns)}
      cells={kept(cells)}
      selected={selected}
      {...(onSelect === undefined ? {} : { onRowClick: onSelect })}
      // A parent row is bold throughout, as the locked design's `.r.parent`.
      className={cn(parent && 'font-semibold', className)}
    />
  );
}
