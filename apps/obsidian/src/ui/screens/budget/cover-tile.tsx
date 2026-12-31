import { useQuery } from '@tanstack/react-query';
import { money, type BudgetStatusView, type Money } from '@allotr/shared';
import { Amount } from '@/components/amount';
import { ButtonLink } from '@/components/button-link';
import { SectionTitle, Tile } from '@/components/layout';
import { Row } from '@/components/row';
import type { RowColumn } from '@/components/row-columns';
import { CategoryIcon } from '@/components/states';
import { IconCoinsLine, IconWallet3Line } from '@/generated/icons';
import { coversQuery } from '@/lib/budgets';
import { t } from '@/messages/t';
import type { BudgetRow } from '../dashboard/tiles/budgets.ts';
import { TileFailed } from '../dashboard/tiles/tile-failed.tsx';
import { moneyTrack } from './columns.ts';

const useCovers = () => useQuery(coversQuery);
type Covers = NonNullable<ReturnType<typeof useCovers>['data']>['covers'];

type PaidLine = Readonly<{
  key: string;
  row: BudgetRow | undefined;
  name: string;
  /** Who paid; null for what nothing covered. */
  source: string | null;
  amount: Money;
}>;

/**
 * One line per source that covered an entry, and one for what nothing
 * covered. Every amount is the server's.
 */
function coverLines(
  covers: Covers,
  data: BudgetStatusView,
  rowOf: ReadonlyMap<string, BudgetRow>,
): PaidLine[] {
  const nameOf = new Map(data.budgets.map((b) => [b.id, b.name]));
  return covers.flatMap((line) => {
    const base = {
      row: line.budgetId === null ? undefined : rowOf.get(line.budgetId),
      name:
        (line.budgetId === null ? undefined : nameOf.get(line.budgetId)) ??
        (line.loan
          ? t('budgetBudgets.cover.loan')
          : t('budgetBudgets.cover.unbudgeted')),
    };
    const taken = line.covers
      .filter((c) => c.amount.amountMinor > 0)
      .map((c, index) => ({
        ...base,
        key: `${line.entryId}-${String(index)}`,
        source: c.name,
        amount: c.amount,
      }));
    return line.uncovered.amountMinor > 0
      ? [
          ...taken,
          {
            ...base,
            key: `${line.entryId}-uncovered`,
            source: null,
            amount: money(-line.uncovered.amountMinor, line.uncovered.currency),
          },
        ]
      : taken;
  });
}

/** Who paid for what went over this period, and who is next in line. */
export function CoverTile({
  data,
  rows,
  className,
}: {
  data: BudgetStatusView;
  rows: readonly BudgetRow[];
  className?: string;
}) {
  const covers = useCovers();
  const rowOf = new Map(
    rows.flatMap((row) => (row.budget === null ? [] : [[row.budget.id, row]])),
  );
  const lines = coverLines(covers.data?.covers ?? [], data, rowOf);
  const next = data.coverOrder.slice(0, 3).map((item) => ({
    ...item,
    row: rowOf.get(item.id),
    left:
      item.kind === 'free'
        ? data.free
        : data.budgets.find((b) => b.id === item.id)?.left,
  }));
  const columns: readonly RowColumn[] = [
    { width: 'calc(var(--u) * 2)' },
    { width: 'minmax(0, 1fr)' },
    {
      width: moneyTrack(
        [...lines, ...next.map((n) => ({ amount: n.left }))].map(
          (l) => l.amount,
        ),
      ),
    },
  ];
  return (
    <Tile
      title={t('budgetBudgets.cover.title')}
      scroll={t('budgetBudgets.detail.coverScroll')}
      {...(className === undefined ? {} : { className })}
      bodyClassName="px-0"
      actions={
        <ButtonLink to="/budget/$sub" params={{ sub: 'cover-order' }}>
          {t('budgetBudgets.cover.order')}
        </ButtonLink>
      }
    >
      {covers.isError ? (
        <div className="px-pad">
          <TileFailed
            retry={() => {
              void covers.refetch();
            }}
          />
        </div>
      ) : lines.length === 0 ? (
        <p className="px-pad font-ui text-text-muted">
          {t('budgetBudgets.cover.none')}
        </p>
      ) : (
        lines.map((line) => (
          <Row
            key={line.key}
            columns={columns}
            cells={[
              line.row?.icon == null ? (
                <IconCoinsLine key="i" className="size-4 text-text-muted" />
              ) : (
                <CategoryIcon
                  key="i"
                  name={line.row.icon}
                  color={line.row.colour}
                />
              ),
              <span key="n" className="font-ui">
                {line.name}
                <span className="text-text-muted">
                  {' '}
                  {line.source === null
                    ? t('budgetBudgets.cover.notCovered')
                    : `${t('budgetBudgets.cover.from')} ${line.source}`}
                </span>
              </span>,
              <Amount
                key="a"
                amount={line.amount}
                kind={line.source === null ? 'expense' : 'plain'}
                className="block text-right"
              />,
            ]}
          />
        ))
      )}
      {next.length === 0 ? null : (
        <div className="px-pad">
          <SectionTitle>{t('budgetBudgets.cover.nextTitle')}</SectionTitle>
        </div>
      )}
      {next.map((item) => {
        const Icon = item.kind === 'free' ? IconWallet3Line : IconCoinsLine;
        return (
          <Row
            key={item.id}
            columns={columns}
            cells={[
              item.row?.icon == null ? (
                <Icon key="i" className="size-4 text-text-muted" />
              ) : (
                <CategoryIcon
                  key="i"
                  name={item.row.icon}
                  color={item.row.colour}
                />
              ),
              <span key="m" className="font-ui">
                {item.kind === 'free'
                  ? t('budgetBudgets.order.free')
                  : item.name}
              </span>,
              item.left === undefined ? null : (
                <Amount
                  key="a"
                  amount={item.left}
                  className="block text-right text-text-muted"
                />
              ),
            ]}
          />
        );
      })}
    </Tile>
  );
}
