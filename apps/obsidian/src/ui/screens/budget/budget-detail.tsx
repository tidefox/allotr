import { chars } from '@/components/row-columns';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import {
  addDays,
  type BudgetStatusView,
  type BudgetView,
  type CategoryView,
} from '@allotr/shared';
import { Amount } from '@/components/amount';
import { Bar } from '@/components/bars';
import { ButtonLink } from '@/components/button-link';
import { Button } from '@/components/buttons';
import { isNearLimit } from '@/components/cubes';
import { MenuButton, MenuItem } from '@/components/menu';
import { Figure } from '@/components/pixels';
import { Row } from '@/components/row';
import type { RowColumn } from '@/components/row-columns';
import { IconMore2Line } from '@/generated/icons';
import { canDelete } from '@/features/budget/budget-draft';
import { formatTerminalDate } from '@/features/today/format';
import { formatMoney } from '@/lib/format-money';
import { accountsQuery, ledgerQuery } from '@/lib/ledger';
import { toneClass, valueTone } from '@/lib/value-tone';
import { t } from '@/messages/t';
import type { BudgetRow } from '../dashboard/tiles/budgets.ts';
import { budgetEntries } from './budget-entries.ts';
import { subCandidates } from './budgets-model.ts';
import type { BudgetSheetMode } from './budget-sheet.tsx';
import { moneyTrack } from './columns.ts';
import { Fact, Facts, SectionHead } from '@/components/facts';
import { DetailPane } from './detail-parts.tsx';

const locale = 'en';
const SHOWN = 8;

export type BudgetAction =
  | Readonly<{ sheet: BudgetSheetMode }>
  | Readonly<{ confirm: 'end' | 'delete'; budget: BudgetView }>;

/** One budget: what is left, where it went and what covered it. */
export function BudgetDetail({
  row,
  budget,
  data,
  categories,
  pace,
  sheet,
  onAction,
  onClose,
}: {
  row: BudgetRow;
  budget: BudgetView;
  data: BudgetStatusView;
  categories: readonly CategoryView[];
  pace: number | undefined;
  sheet: boolean;
  onAction: (action: BudgetAction) => void;
  onClose: () => void;
}) {
  const over = row.left.amountMinor < 0;
  const buffer = budget.target.kind === 'buffer';
  const some = (amount: { amountMinor: number }) => amount.amountMinor > 0;
  return (
    <DetailPane
      sheet={sheet}
      title={budget.name}
      subtitle={
        budget.mode === 'set-aside'
          ? t('budgetBudgets.tree.setAside')
          : t('budgetBudgets.detail.daily')
      }
      scroll={t('budgetBudgets.detail.scroll')}
      onClose={onClose}
      actions={
        <BudgetActions
          budget={budget}
          data={data}
          categories={categories}
          onAction={onAction}
        />
      }
    >
      <Figure
        text={formatMoney(row.left, 'symbol', locale).replace('-', '−')}
        className={toneClass[valueTone(row.left.amountMinor)]}
      />
      <p className="text-text-muted">
        {t(
          over ? 'budgetBudgets.detail.overOf' : 'budgetBudgets.detail.leftOf',
          { planned: formatMoney(budget.planned, 'symbol', locale) },
        )}
      </p>
      {buffer ? null : (
        <Bar
          value={row.fraction}
          over={row.over}
          near={!row.over && isNearLimit(row.fraction)}
          pace={row.setAside ? undefined : pace}
          label={t('budgetBudgets.tree.barLabel', { name: budget.name })}
          className="my-3"
        />
      )}
      <Facts>
        {buffer ? null : (
          <Fact label={t('budgetBudgets.detail.spent')}>
            <Amount amount={budget.spent} />
          </Fact>
        )}
        {some(budget.carriedIn) ? (
          <Fact label={t('budgetBudgets.detail.carriedIn')}>
            <Amount amount={budget.carriedIn} />
          </Fact>
        ) : null}
        {budget.coverUsed.map((cover) => (
          <Fact
            key={cover.source}
            label={t('budgetBudgets.detail.covered', { name: cover.name })}
          >
            <Amount amount={cover.amount} />
          </Fact>
        ))}
        {some(budget.coveredOut) ? (
          <Fact label={t('budgetBudgets.detail.coveredOut')}>
            <Amount amount={budget.coveredOut} />
          </Fact>
        ) : null}
        {some(budget.restored) ? (
          <Fact label={t('budgetBudgets.detail.restored')}>
            <Amount amount={budget.restored} />
          </Fact>
        ) : null}
        <Fact label={t('budgetBudgets.detail.leftover')}>
          {budget.leftover === 'carry'
            ? t('budgetBudgets.detail.toCarry')
            : t('budgetBudgets.detail.toFree')}
        </Fact>
      </Facts>
      {buffer ? null : (
        <Entries budget={budget} data={data} categories={categories} />
      )}
    </DetailPane>
  );
}

/** Edit, and behind ⋮ what is done once in a while. */
function BudgetActions({
  budget,
  data,
  categories,
  onAction,
}: {
  budget: BudgetView;
  data: BudgetStatusView;
  categories: readonly CategoryView[];
  onAction: (action: BudgetAction) => void;
}) {
  const buffer = budget.target.kind === 'buffer';
  const subs = subCandidates(budget, data.budgets, categories);
  return (
    <>
      <Button
        aria-label={t('budgetBudgets.detail.editOf', { name: budget.name })}
        onPress={() => {
          onAction({ sheet: { kind: 'edit', budget } });
        }}
      >
        {t('budgetBudgets.detail.edit')}
      </Button>
      {buffer ? null : (
        <MenuButton
          variant="icon"
          icon={IconMore2Line}
          label={t('budgetBudgets.tree.actionsOf', { name: budget.name })}
          title={budget.name}
        >
          {subs.length === 0 ? null : (
            <MenuItem
              id="sub"
              label={t('budgetBudgets.menu.addSub')}
              onAction={() => {
                onAction({
                  sheet: { kind: 'sub', parent: budget, categories: subs },
                });
              }}
            />
          )}
          <MenuItem
            id="end"
            label={t('budgetBudgets.menu.end')}
            onAction={() => {
              onAction({ confirm: 'end', budget });
            }}
          />
          {canDelete(budget, data.period.from) ? (
            <MenuItem
              id="delete"
              destructive
              label={t('budgetBudgets.menu.delete')}
              onAction={() => {
                onAction({ confirm: 'delete', budget });
              }}
            />
          ) : null}
        </MenuButton>
      )}
    </>
  );
}

/** What was spent from it this period, newest first. */
function Entries({
  budget,
  data,
  categories,
}: {
  budget: BudgetView;
  data: BudgetStatusView;
  categories: readonly CategoryView[];
}): ReactNode {
  const navigate = useNavigate();
  const { target } = budget;
  const accounts = useQuery(accountsQuery);
  const entries = useInfiniteQuery(
    ledgerQuery({
      ...(target.kind === 'category'
        ? { categoryId: target.categoryId }
        : target.kind === 'tag'
          ? { tagId: target.tagId }
          : {}),
      from: data.period.from,
      to: addDays(data.period.to, -1),
      type: 'expense',
      undone: 'hide',
    }),
  );
  const rows = budgetEntries(
    budget,
    data.budgets,
    entries.data?.pages[0]?.transactions ?? [],
    accounts.data?.accounts ?? [],
    categories,
  ).slice(0, SHOWN);
  const columns: readonly RowColumn[] = [
    { width: chars(6) },
    { width: 'minmax(0, 1fr)' },
    { width: moneyTrack(rows.map((r) => r.amount)) },
  ];
  const ready = entries.data !== undefined && accounts.data !== undefined;
  return (
    <>
      <SectionHead
        className="-mx-pad"
        title={t('budgetBudgets.detail.entries')}
      >
        {target.kind !== 'category' || rows.length === 0 ? null : (
          <ButtonLink
            to="/transactions"
            search={{ categories: [target.categoryId], type: 'expense' }}
            kind="bare"
            aria-label={t('budgetBudgets.detail.allOf', { name: budget.name })}
          >
            {t('budgetBudgets.detail.all')}
          </ButtonLink>
        )}
      </SectionHead>
      {ready && rows.length === 0 ? (
        <p className="font-ui text-text-muted">
          {t('budgetBudgets.detail.noEntries')}
        </p>
      ) : (
        <div className="-mx-pad">
          {rows.map((entry) => (
            <Row
              key={entry.id}
              columns={columns}
              onPress={() => {
                void navigate({
                  to: '/transactions',
                  search: { entry: entry.id },
                });
              }}
              cells={[
                <span key="d" className="text-text-muted">
                  {formatTerminalDate(entry.occurredOn, locale)}
                </span>,
                <span
                  key="n"
                  className={
                    entry.note === null ? 'font-ui text-text-muted' : 'font-ui'
                  }
                >
                  {entry.note ??
                    entry.fallback ??
                    t('budgetBudgets.detail.noNote')}
                </span>,
                entry.amount === null ? null : (
                  <Amount
                    key="a"
                    amount={entry.amount}
                    className="block text-right"
                  />
                ),
              ]}
            />
          ))}
        </div>
      )}
    </>
  );
}
