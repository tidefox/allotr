import { ButtonLink } from '@/components/button-link';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { SkeletonTile } from '@/components/bars';
import { Tile } from '@/components/layout';
import { EmptyState } from '@/components/states';
import { useFrameWidth } from '@/components/use-frame-width';
import { ChartLegend } from '@/charts/chart';
import { budgetsQuery } from '@/lib/budgets';
import { categoriesQuery } from '@/lib/ledger';
import { t } from '@/messages/t';
import { rowTemplates } from '@/components/row';
import {
  BudgetLine,
  fittedLineColumns,
  lineColumns,
} from '@/screens/budget/budget-line';
import { TileFailed } from './tile-failed.tsx';
import { budgetRows, periodPace } from './budgets.ts';

export function BudgetsTile() {
  const budgets = useQuery(budgetsQuery);
  const categories = useQuery(categoriesQuery);
  // A phone shows left only, so the subtitle names only that column.
  const compact = useFrameWidth() < 600;
  // Rows follow the frame, but the tile can be far narrower than it; below
  // this width spent has no room beside left.
  const body = useRef<HTMLDivElement>(null);
  const [roomy, setRoomy] = useState(false);
  const ready = budgets.data !== undefined;
  useEffect(() => {
    const el = body.current;
    if (el === null) return;
    const observer = new ResizeObserver(([entry]) => {
      setRoomy((entry?.contentRect.width ?? 0) >= 440);
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, [ready]);
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const title = t('dashboardTiles.budgets.title');
  if (budgets.isError) {
    return (
      <Tile title={title}>
        <TileFailed
          retry={() => {
            void budgets.refetch();
          }}
        />
      </Tile>
    );
  }
  if (budgets.data === undefined) return <SkeletonTile rows={4} />;
  const rows = budgetRows(budgets.data, categories.data?.categories ?? []);
  const shown = rows.filter(
    (row) =>
      (row.role !== 'child' && row.role !== 'last-child') ||
      !folded.has(row.group),
  );
  const pace = periodPace(budgets.data);
  const showLead = rows.some((r) => r.role !== 'flat');
  const toggle = (group: string) => {
    setFolded((before) => {
      const next = new Set(before);
      if (!next.delete(group)) next.add(group);
      return next;
    });
  };
  return (
    <Tile
      title={title}
      subtitle={t(
        compact || !roomy
          ? 'dashboardTiles.budgets.subtitleCompact'
          : 'dashboardTiles.budgets.subtitle',
      )}
      actions={
        <>
          {pace === null ? null : (
            <ChartLegend
              className="mt-0 pt-0"
              items={[
                {
                  label: t('dashboardTiles.budgets.pace'),
                  mark: 'tick',
                  color: 'bg-primary',
                },
              ]}
            />
          )}
          <ButtonLink to="/budget/$sub" params={{ sub: 'budgets' }}>
            {t('dashboardTiles.budgets.all')}
          </ButtonLink>
        </>
      }
      bodyClassName="flex flex-col px-0"
    >
      {rows.length === 0 ? (
        <EmptyState
          title={t('dashboardTiles.budgets.emptyTitle')}
          hint={t('dashboardTiles.budgets.emptyHint')}
        />
      ) : (
        <div
          ref={body}
          // In a pane taller than the list the rows share the room, up to
          // five cubes each.
          className="row-grid grid flex-1 auto-rows-[minmax(var(--h-row),1fr)] gap-x-2"
          style={{
            ...rowTemplates(lineColumns(fittedLineColumns, showLead, roomy)),
            maxHeight: `calc(var(--u) * ${String(shown.length * 5)})`,
          }}
        >
          {shown.map((row) => (
            <BudgetLine
              key={row.id}
              row={row}
              columns={fittedLineColumns}
              subgrid
              showSpent={roomy}
              showLead={showLead}
              pace={pace?.fraction}
              expanded={!folded.has(row.group)}
              onToggle={() => {
                toggle(row.group);
              }}
              foldLabel={t(
                folded.has(row.group)
                  ? 'dashboardTiles.budgets.expand'
                  : 'dashboardTiles.budgets.collapse',
                { name: row.name },
              )}
              setAsideLabel={roomy ? t('dashboardTiles.budgets.setAside') : ''}
              barLabel={t(
                row.setAside
                  ? 'dashboardTiles.budgets.barLabelSetAside'
                  : 'dashboardTiles.budgets.barLabel',
                { name: row.name },
              )}
            />
          ))}
        </div>
      )}
    </Tile>
  );
}
