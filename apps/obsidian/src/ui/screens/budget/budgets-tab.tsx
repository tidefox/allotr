import { useQuery } from '@tanstack/react-query';
import { useMemo, useState, type ReactNode } from 'react';
import {
  addDays,
  type BudgetStatusView,
  type CategoryView,
} from '@allotr/shared';
import { Amount } from '@/components/amount';
import { SkeletonTile } from '@/components/bars';
import { Button } from '@/components/buttons';
import { Split, Stack, Tile } from '@/components/layout';
import { OverlayScrollbar } from '@/components/overlay-scrollbar';
import { Row } from '@/components/row';
import type { RowColumn } from '@/components/row-columns';
import { EmptyState } from '@/components/states';
import { useFrameWidth } from '@/components/use-frame-width';
import { ChartLegend } from '@/charts/chart';
import { IconAddLine } from '@/generated/icons';
import { formatTerminalDate } from '@/features/today/format';
import { budgetsQuery } from '@/lib/budgets';
import { formatMoney } from '@/lib/format-money';
import { categoriesQuery } from '@/lib/ledger';
import { t } from '@/messages/t';
import { CycleAllocationTile } from '../dashboard/tiles/cycle-allocation.tsx';
import {
  budgetRows,
  periodPace,
  type BudgetRow,
} from '../dashboard/tiles/budgets.ts';
import { TileFailed } from '../dashboard/tiles/tile-failed.tsx';
import { BudgetConfirmSheet } from './budget-confirm-sheet.tsx';
import { BudgetDetail, type BudgetAction } from './budget-detail.tsx';
import { BudgetLine } from './budget-line.tsx';
import { BudgetSheet } from './budget-sheet.tsx';
import { budgetSections, freeCategories } from './budgets-model.ts';
import { moneyTrack, textTrack } from './columns.ts';
import { CoverTile } from './cover-tile.tsx';
import { ListBreak } from './detail-parts.tsx';

const locale = 'en';

// Budgets (docs/ui.md §6): the budget tree, the cycle allocation, one budget
// and who covered overspending this period. Every figure is the server's; the
// tree only groups budgets under their parent category.
export function BudgetsTab() {
  const status = useQuery(budgetsQuery);
  const categories = useQuery(categoriesQuery);
  const [action, setAction] = useState<BudgetAction | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const wide = useFrameWidth() >= 1000;
  const data = status.data;
  const cats = useMemo(
    () => categories.data?.categories ?? [],
    [categories.data],
  );
  const rows = useMemo(
    () => (data === undefined ? [] : budgetRows(data, cats)),
    [data, cats],
  );

  if (status.isError) {
    return (
      <Stack className="min-h-full">
        <Tile title={t('budgetBudgets.tree.title')}>
          <TileFailed
            retry={() => {
              void status.refetch();
            }}
          />
        </Tile>
      </Stack>
    );
  }
  if (data === undefined) {
    return (
      <Split
        fill
        list={<SkeletonTile rows={8} />}
        detail={<SkeletonTile rows={4} />}
      />
    );
  }
  // Beside the list one budget is always open; a sheet opens on a tap.
  const budgets = rows.filter((row) => row.budget !== null);
  const open =
    budgets.find((row) => row.id === picked) ?? (wide ? budgets[0] : undefined);
  const close = () => {
    setPicked(null);
  };
  const detail =
    open?.budget == null ? null : (
      <BudgetDetail
        key={open.id}
        row={open}
        budget={open.budget}
        data={data}
        categories={cats}
        pace={periodPace(data)?.fraction}
        sheet={!wide}
        onAction={(next) => {
          if (!wide) close();
          setAction(next);
        }}
        onClose={close}
      />
    );
  const tree = (
    <TreeTile
      data={data}
      rows={rows}
      categories={cats}
      selected={wide ? open?.id : undefined}
      onSelect={setPicked}
      onAction={setAction}
    />
  );
  const cover = (
    <CoverTile
      data={data}
      rows={rows}
      className={detail === null ? '' : 'wide:max-h-1/2'}
    />
  );
  return (
    <>
      {wide ? (
        <Split
          fill
          list={
            <OverlayScrollbar
              label={t('budgetBudgets.detail.listScroll')}
              className="flex-1"
            >
              <Stack className="min-h-full">
                {tree}
                <CycleAllocationTile span={3} />
              </Stack>
            </OverlayScrollbar>
          }
          detail={
            <Stack className="h-full min-h-0">
              {detail}
              {cover}
            </Stack>
          }
        />
      ) : (
        <Stack className="min-h-full">
          {tree}
          <CycleAllocationTile span={3} />
          {cover}
        </Stack>
      )}
      {wide ? null : detail}
      {action === null ? null : 'sheet' in action ? (
        <BudgetSheet
          mode={action.sheet}
          currency={data.available.currency}
          onClose={() => {
            setAction(null);
          }}
        />
      ) : (
        <BudgetConfirmSheet
          action={action.confirm}
          budget={action.budget}
          onClose={() => {
            setAction(null);
          }}
        />
      )}
    </>
  );
}

/** "sep 25 – oct 22": the period's first and last day (`to` is exclusive). */
function periodText(period: BudgetStatusView['period']): string {
  return t('budgetBudgets.tree.period', {
    from: formatTerminalDate(period.from, locale),
    to: formatTerminalDate(addDays(period.to, -1), locale),
  });
}

function TreeTile({
  data,
  rows,
  categories,
  selected,
  onSelect,
  onAction,
}: {
  data: BudgetStatusView;
  rows: readonly BudgetRow[];
  categories: readonly CategoryView[];
  selected: string | undefined;
  onSelect: (id: string) => void;
  onAction: (action: BudgetAction) => void;
}) {
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const { daily, setAside } = budgetSections(rows);
  const pace = periodPace(data);
  const free = freeCategories(data.budgets, categories);
  const money = (amount: BudgetRow['spent']) =>
    formatMoney(amount, 'symbol', locale);
  // What was carried in is not in `planned`, so `of` would mislead there.
  const plannedOf = (row: BudgetRow) =>
    row.budget?.carriedIn.amountMinor === 0 &&
    row.budget.target.kind !== 'buffer'
      ? row.budget.planned
      : undefined;
  const spentText = (row: BudgetRow) => {
    const planned = plannedOf(row);
    return planned === undefined
      ? money(row.spent)
      : `${money(row.spent)} ${t('budgetBudgets.tree.of')} ${money(planned)}`;
  };
  const lefts = moneyTrack([
    ...rows.map((row) => row.left),
    data.totals.left,
    data.dailyLeft,
    data.unbudgeted,
    data.free,
    data.held,
  ]);
  const showLead = rows.some((row) => row.role !== 'flat');
  // Lead, icon, name, bar, spent, left. A phone drops spent: left is the
  // figure to act on, and the detail has both.
  const columns: readonly RowColumn[] = [
    { width: 'calc(var(--u) * 3)' },
    { width: 'calc(var(--u) * 2)' },
    { width: 'minmax(0, 1.3fr)', at: { compact: 'minmax(0, 1.6fr)' } },
    { width: 'minmax(4.5rem, 1fr)', at: { compact: 'minmax(3rem, 1fr)' } },
    {
      width: moneyTrack([...rows.map((row) => row.spent), data.totals.spent]),
      from: 'medium',
      at: { wide: textTrack(rows.map(spentText), 7) },
    },
    { width: lefts },
  ];
  const line = (row: BudgetRow, inSetAside: boolean): ReactNode => {
    const { budget } = row;
    if (
      (row.role === 'child' || row.role === 'last-child') &&
      folded.has(row.group)
    )
      return null;
    // A header with no budget of its own opens a new one under it.
    const subs =
      budget === null && row.categoryId !== null
        ? free.filter((c) => c.parentId === row.categoryId)
        : [];
    return (
      <BudgetLine
        key={row.id}
        row={row}
        pace={pace?.fraction}
        expanded={!folded.has(row.group)}
        onToggle={() => {
          setFolded((current) => {
            const next = new Set(current);
            if (!next.delete(row.group)) next.add(row.group);
            return next;
          });
        }}
        foldLabel={t('budgetBudgets.tree.fold', { name: row.name })}
        setAsideLabel={
          inSetAside ? undefined : t('budgetBudgets.tree.setAside')
        }
        barLabel={t('budgetBudgets.tree.barLabel', { name: row.name })}
        columns={columns}
        showLead={showLead}
        planned={plannedOf(row)}
        selected={row.id === selected}
        onSelect={
          budget === null
            ? undefined
            : () => {
                onSelect(row.id);
              }
        }
        aside={
          subs.length === 0 ? undefined : (
            <Button
              kind="bare"
              icon={IconAddLine}
              aria-label={t('budgetBudgets.tree.addSubOf', { name: row.name })}
              onPress={() => {
                onAction({ sheet: { kind: 'create', categories: subs } });
              }}
            />
          )
        }
      />
    );
  };
  return (
    <Tile
      primary
      title={t('budgetBudgets.tree.title')}
      subtitle={periodText(data.period)}
      bodyClassName="px-0"
      actions={
        <Button
          icon={IconAddLine}
          aria-label={t('budgetBudgets.tree.addLabel')}
          onPress={() => {
            onAction({ sheet: { kind: 'create', categories: free } });
          }}
        >
          {t('budgetBudgets.tree.add')}
        </Button>
      }
    >
      {rows.length === 0 ? (
        <EmptyState
          title={t('budgetBudgets.tree.emptyTitle')}
          hint={t('budgetBudgets.tree.emptyHint')}
        />
      ) : (
        <>
          {daily.map((row) => line(row, false))}
          {setAside.length === 0 ? null : (
            <ListBreak title={t('budgetBudgets.tree.setAside')}>
              <Amount amount={data.held} />
            </ListBreak>
          )}
          {setAside.map((row) => line(row, true))}
          <Totals data={data} lefts={lefts} />
          {pace === null ? null : (
            <ChartLegend
              className="px-pad"
              items={[
                {
                  label: t('budgetBudgets.tree.pace', {
                    day: pace.day,
                    length: pace.length,
                  }),
                  mark: 'tick',
                  color: 'bg-primary',
                },
              ]}
            />
          )}
        </>
      )}
    </Tile>
  );
}

/** The server's own totals; the browser adds nothing up. */
function Totals({ data, lefts }: { data: BudgetStatusView; lefts: string }) {
  const lines = [
    ['total', t('budgetBudgets.tree.total'), data.totals.left],
    ['daily', t('budgetBudgets.tree.totalDaily'), data.dailyLeft],
    ['unbudgeted', t('budgetBudgets.tree.totalUnbudgeted'), data.unbudgeted],
    ['free', t('budgetBudgets.tree.totalFree'), data.free],
  ] as const;
  return (
    <div className="mt-2 border-t-2 pt-1 text-text-muted">
      {lines.map(([id, label, amount]) => (
        <Row
          key={id}
          columns={[{ width: 'minmax(0, 1fr)' }, { width: lefts }]}
          className={id === 'total' ? 'text-text' : ''}
          cells={[
            // It wraps: the amount in it is never cut.
            <span key="l" className="block font-ui whitespace-normal">
              {label}
              {id === 'total' ? (
                <span className="text-text-muted">
                  {' '}
                  {t('budgetBudgets.tree.totalSpent', {
                    spent: formatMoney(data.totals.spent, 'symbol', locale),
                  })}
                </span>
              ) : null}
            </span>,
            <Amount key="a" amount={amount} className="block text-right" />,
          ]}
        />
      ))}
    </div>
  );
}
