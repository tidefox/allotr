import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  Button as AriaButton,
  GridList,
  GridListItem,
  useDragAndDrop,
} from 'react-aria-components';
import type {
  BudgetStatusView,
  CategoryView,
  CoverPreviewView,
} from '@allotr/shared';
import { Amount } from '@/components/amount';
import { SkeletonTile } from '@/components/bars';
import { Button, Tag } from '@/components/buttons';
import { Split, Stack, Tile } from '@/components/layout';
import { ChoiceField, TextField } from '@/components/form-fields';
import { CategoryIcon, EmptyState } from '@/components/states';
import {
  IconArrowDownLine,
  IconArrowUpLine,
  IconCoinsLine,
  IconWallet3Line,
} from '@/generated/icons';
import { moveItem } from '@/features/budget/order';
import { useCoverPreview } from '@/features/budget/cover-preview';
import { budgetQueryKeys, budgetsQuery, setCoverOrder } from '@/lib/budgets';
import { accountsQuery, categoriesQuery } from '@/lib/ledger';
import { t } from '@/messages/t';
import { budgetRows } from '../dashboard/tiles/budgets.ts';
import { TileFailed } from '../dashboard/tiles/tile-failed.tsx';
import { reorder } from '@/lib/reorder';
import { moneyTrack } from './columns.ts';
import { Fact, Facts } from '@/components/facts';
import { previewRequest } from './cover-order-model.ts';

// Cover order (docs/ui.md §6): who pays first when a budget overspends, as
// a list you reorder by dragging a row or with ↑ ↓, and a preview that asks
// the server where an overspend would take its money from.
export function CoverOrderTab() {
  const status = useQuery(budgetsQuery);
  const categories = useQuery(categoriesQuery);
  if (status.isError) {
    return (
      <Stack className="min-h-full">
        <Tile title={t('budgetBudgets.order.title')}>
          <TileFailed
            retry={() => {
              void status.refetch();
            }}
          />
        </Tile>
      </Stack>
    );
  }
  if (status.data === undefined) {
    return (
      <Split
        even
        fill
        list={<SkeletonTile rows={5} />}
        detail={<SkeletonTile rows={5} />}
      />
    );
  }
  return (
    <Split
      even
      fill
      className="narrow:min-h-full narrow:grid-rows-[auto_1fr]"
      list={
        <OrderTile
          data={status.data}
          categories={categories.data?.categories ?? []}
        />
      }
      detail={<NextTile data={status.data} />}
    />
  );
}

function sourceName(item: BudgetStatusView['coverOrder'][number]): string {
  if (item.kind === 'free') return t('budgetBudgets.order.free');
  if (item.kind === 'buffer') return t('budgetBudgets.order.buffer');
  return item.name;
}

function OrderTile({
  data,
  categories,
}: {
  data: BudgetStatusView;
  categories: readonly CategoryView[];
}) {
  const queryClient = useQueryClient();
  const rows = budgetRows(data, categories);
  const rowOf = new Map(
    rows.flatMap((row) =>
      row.budget === null || row.icon === null
        ? []
        : [[row.budget.id, row] as const],
    ),
  );
  const budgets = new Map(data.budgets.map((b) => [b.id, b]));
  const server = data.coverOrder;
  // The order shown while a save is in flight, so a move feels instant.
  const [pending, setPending] = useState<readonly string[] | null>(null);
  const ids = pending ?? server.map((item) => item.id);
  const byId = new Map(server.map((item) => [item.id, item]));
  const save = useMutation({
    mutationFn: (order: readonly string[]) => setCoverOrder(order),
    onSettled: async () => {
      await Promise.all(
        budgetQueryKeys.map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      );
      setPending(null);
    },
  });
  const apply = (next: string[]) => {
    setPending(next);
    save.mutate(next);
  };
  const leftOf = (item: BudgetStatusView['coverOrder'][number]) => {
    const budget = budgets.get(item.id);
    if (item.kind === 'free') return data.free;
    return budget?.mode === 'set-aside' ? budget.held : budget?.left;
  };
  const track = moneyTrack(server.map(leftOf));
  const { dragAndDropHooks } = useDragAndDrop({
    getItems: (keys) => [...keys].map((key) => ({ 'text/plain': String(key) })),
    onReorder: (event) => {
      const target = String(event.target.key);
      apply(
        reorder(
          ids,
          new Set([...event.keys].map(String)),
          target,
          event.target.dropPosition === 'before' ? 'before' : 'after',
        ),
      );
    },
  });
  return (
    <Tile
      title={t('budgetBudgets.order.title')}
      primary
      className="h-full"
      scroll={t('budgetBudgets.order.listLabel')}
      bodyClassName="px-0"
    >
      {ids.length === 0 ? (
        <EmptyState
          title={t('budgetBudgets.order.emptyTitle')}
          hint={t('budgetBudgets.order.emptyHint')}
        />
      ) : (
        <>
          <p className="px-pad pb-1 font-ui text-text-muted">
            {t('budgetBudgets.order.intro')}
          </p>
          <GridList
            aria-label={t('budgetBudgets.order.listLabel')}
            dragAndDropHooks={dragAndDropHooks}
            selectionMode="none"
          >
            {ids.map((id, index) => {
              const item = byId.get(id);
              if (item === undefined) return null;
              const name = sourceName(item);
              const row = rowOf.get(id);
              const Icon =
                item.kind === 'free' ? IconWallet3Line : IconCoinsLine;
              const left = leftOf(item);
              return (
                <GridListItem
                  key={id}
                  id={id}
                  textValue={name}
                  className="outline-none hover:bg-card focus-visible:bg-card data-[dragging]:bg-card-raised data-[drop-target]:bg-card"
                >
                  <div className="tight flex min-h-row items-center gap-2 pr-2 pl-pad">
                    {/* Keyboard and screen reader users pick a row up with
                        this; it shows only while it has focus, so there is
                        no drag handle to see. */}
                    <AriaButton
                      slot="drag"
                      className="sr-only focus-visible:not-sr-only focus-visible:text-primary"
                    >
                      ↕
                    </AriaButton>
                    <span className="w-[3ch] shrink-0 text-text-muted">
                      {t('budgetBudgets.cover.place', { n: index + 1 })}
                    </span>
                    {row?.icon == null ? (
                      <Icon
                        aria-hidden="true"
                        className="size-4 shrink-0 text-text-muted"
                      />
                    ) : (
                      <CategoryIcon name={row.icon} color={row.colour} />
                    )}
                    <span className="min-w-0 flex-1 truncate font-ui">
                      {name}
                      {budgets.get(id)?.mode === 'set-aside' ? (
                        <span className="text-text-muted">
                          {' '}
                          {t('budgetBudgets.order.setAside')}
                        </span>
                      ) : null}
                    </span>
                    {left === undefined ? null : (
                      <span
                        className="shrink-0 text-right"
                        style={{ width: track }}
                      >
                        <Amount amount={left} />
                      </span>
                    )}
                    <span className="flex shrink-0">
                      <Button
                        kind="bare"
                        className="disabled:bg-transparent"
                        icon={IconArrowUpLine}
                        aria-label={t('budgetBudgets.order.up', { name })}
                        isDisabled={index === 0}
                        onPress={() => {
                          apply(moveItem(ids, index, index - 1));
                        }}
                      />
                      <Button
                        kind="bare"
                        className="disabled:bg-transparent"
                        icon={IconArrowDownLine}
                        aria-label={t('budgetBudgets.order.down', { name })}
                        isDisabled={index === ids.length - 1}
                        onPress={() => {
                          apply(moveItem(ids, index, index + 1));
                        }}
                      />
                    </span>
                  </div>
                </GridListItem>
              );
            })}
          </GridList>
          {save.isError ? (
            <p role="alert" className="px-pad pt-2 text-negative">
              {t('budgetBudgets.order.saveFailed')}
            </p>
          ) : null}
        </>
      )}
    </Tile>
  );
}

function NextTile({ data }: { data: BudgetStatusView }) {
  const accounts = useQuery(accountsQuery);
  const onBudget = (accounts.data?.accounts ?? []).filter(
    (a) => a.budgetGroup === 'on' && !a.archived,
  );
  const budgets = data.budgets.filter((b) => b.target.kind === 'category');
  // The first of each to begin with, so an amount is enough to get an answer.
  const [budgetId, setBudgetId] = useState<string | null>(null);
  const [accountId, setAccountId] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const budget = budgets.find((b) => b.id === budgetId) ?? budgets[0];
  const account = onBudget.find((a) => a.id === accountId) ?? onBudget[0];
  const request = previewRequest({
    budget,
    accountId: account?.id ?? '',
    currency: account?.currency,
    amount,
  });
  const { preview, key } = useCoverPreview(request);
  const current =
    request !== null && key === JSON.stringify(request) ? preview : undefined;
  return (
    <Tile
      title={t('budgetBudgets.next.title')}
      className="h-full"
      scroll={t('budgetBudgets.next.title')}
    >
      {budgets.length === 0 ? (
        <p className="font-ui text-text-muted">
          {t('budgetBudgets.next.noBudgets')}
        </p>
      ) : (
        <div className="flex flex-col gap-3">
          <p className="font-ui text-text-muted">
            {t('budgetBudgets.next.intro')}
          </p>
          <TextField
            label={
              account === undefined
                ? t('budgetBudgets.next.amountPlain')
                : t('budgetBudgets.next.amount', {
                    currency: account.currency,
                  })
            }
            value={amount}
            onChange={setAmount}
            inputMode="decimal"
          />
          <ChoiceField
            label={t('budgetBudgets.next.budget')}
            value={budget?.id ?? ''}
            choices={budgets.map((b) => ({ id: b.id, label: b.name }))}
            placeholder={t('budgetBudgets.next.budgetPick')}
            onChange={setBudgetId}
          />
          <ChoiceField
            label={t('budgetBudgets.next.account')}
            value={account?.id ?? ''}
            choices={onBudget.map((a) => ({ id: a.id, label: a.name }))}
            placeholder={t('budgetBudgets.next.accountPick')}
            onChange={setAccountId}
          />
        </div>
      )}
      {current === undefined ? null : (
        <div role="status">
          <Preview preview={current} />
        </div>
      )}
    </Tile>
  );
}

/** Who would pay, in order, and what it does to left today. */
function Preview({ preview }: { preview: CoverPreviewView }) {
  if (!preview.counted) {
    return (
      <p className="pt-3 font-ui text-text-muted">
        {t('budgetBudgets.next.notCounted')}
      </p>
    );
  }
  return (
    <>
      <Facts>
        <Fact label={t('budgetBudgets.next.own')}>
          <Amount amount={preview.own} />
        </Fact>
        {preview.covers.map((cover) => (
          <Fact key={cover.source} label={cover.name} named>
            <Amount amount={cover.amount} />
          </Fact>
        ))}
        {preview.uncovered.amountMinor > 0 ? (
          <Fact label={t('budgetBudgets.next.uncovered')}>
            <Amount amount={preview.uncovered} className="text-negative" />
          </Fact>
        ) : null}
        <Fact label={t('budgetBudgets.next.leftToday')}>
          <Amount amount={preview.leftToday.before} />
          <span aria-hidden="true"> → </span>
          <Amount amount={preview.leftToday.after} />
        </Fact>
      </Facts>
      {preview.covers.length === 0 && !preview.overspend ? (
        <p className="font-ui text-text-muted">
          {t('budgetBudgets.next.noOverspend')}
        </p>
      ) : null}
      {preview.reachesSetAside ? (
        <Tag tone="warning" className="whitespace-normal">
          {t('budgetBudgets.next.reachesSetAside')}
        </Tag>
      ) : null}
    </>
  );
}
