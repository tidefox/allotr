import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useCallback, useMemo, useRef } from 'react';
import { Skeleton } from '@/components/bars';
import { Button } from '@/components/buttons';
import { Split, Tile } from '@/components/layout';
import { Sheet } from '@/components/sheet';
import { EmptyState } from '@/components/states';
import { useCubes } from '@/components/use-cubes';
import { useFrameWidth } from '@/components/use-frame-width';
import { charsOf } from '@/lib/chars';
import { useAutoSelectFirst, WIDE_FROM } from '@/lib/auto-select';
import {
  accountsQuery,
  allAccountsQuery,
  allCategoriesQuery,
  categoriesQuery,
  cyclesQuery,
  ledgerQuery,
  todayQuery,
  type LedgerFilter,
} from '@/lib/ledger';
import { t } from '@/messages/t';
import { EntryDetail } from './detail/entry-detail.tsx';
import { ChipBar, EntryList } from './entry-list.tsx';
import {
  categoryChips,
  removeCategory,
  type FilterChip,
} from './filter-model.ts';
import { sections, summaryParts, summaryText } from './list-model.ts';
import { periodEntries, periodRange } from './period.ts';
import {
  hidesDayEntries,
  reorderBlocked,
  reorderableDays,
  stepsFor,
} from './reorder-model.ts';
import {
  searchOf,
  validateTransactionsSearch,
  viewOf,
  type TransactionsView,
} from './search-params.ts';
import { ListMenus, TransactionsToolbar } from './toolbar.tsx';
import { useDayMove } from './use-day-move.ts';

const locale = 'en';

/**
 * The cubes of the list's title line that are not its words: the padding, the
 * gaps, and what the group and sort menus take beside the group's name.
 */
const LIST_CHROME = 30;

// Transactions (docs/ui.md §6): the filtered list with its totals from the
// server, and the selected entry beside it (from 1000 px) or in a sheet.
// Filters, grouping and the selection live in the URL.
export function TransactionsScreen() {
  const navigate = useNavigate();
  const raw = useSearch({ strict: false });
  const view = useMemo(() => viewOf(validateTransactionsSearch(raw)), [raw]);
  const width = useFrameWidth();
  const wide = width >= WIDE_FROM;
  const listRef = useRef<HTMLDivElement>(null);
  const room = useCubes(listRef).width;

  const today = useQuery(todayQuery);
  const cycles = useQuery(cyclesQuery);
  const accounts = useQuery(allAccountsQuery);
  const openAccounts = useQuery(accountsQuery);
  const categories = useQuery(allCategoriesQuery);
  const openCategories = useQuery(categoriesQuery);

  const change = useCallback(
    (next: Partial<TransactionsView>, replace = false) => {
      void navigate({
        to: '/transactions',
        replace,
        search: (prev) =>
          searchOf({
            ...viewOf(validateTransactionsSearch(prev)),
            ...next,
          }),
      });
    },
    [navigate],
  );

  const range =
    today.data === undefined || cycles.data === undefined
      ? undefined
      : periodRange(view.period, today.data.today, cycles.data.cycles);

  const filter: LedgerFilter = {
    ...range,
    ...(cycles.data === undefined
      ? {}
      : periodEntries(view.period, cycles.data.cycles)),
    q: view.q,
    payee: view.payee,
    type: view.type,
    group: view.group,
    sort: view.sort,
    accountId: view.accounts.length === 0 ? undefined : view.accounts.join(','),
    categoryId:
      view.categories.length === 0 ? undefined : view.categories.join(','),
    undone: view.deleted ? 'show' : 'hide',
  };
  const list = useInfiniteQuery({
    ...ledgerQuery(filter),
    enabled: range !== undefined && range !== null,
  });

  const allCategories = categories.data?.categories;
  const allAccounts = accounts.data?.accounts;
  const menuCategories = openCategories.data?.categories ?? allCategories;
  const menuAccounts = openAccounts.data?.accounts ?? allAccounts;

  const chips = useMemo<FilterChip[]>(() => {
    if (allCategories === undefined || allAccounts === undefined) return [];
    return [
      ...(view.q === undefined ? [] : [{ key: 'q', label: `“${view.q}”` }]),
      ...(view.payee === undefined
        ? []
        : [
            {
              key: 'payee',
              label: t('transactions.filter.payee', { name: view.payee }),
            },
          ]),
      // From 1000 px the strip itself shows which type is on.
      ...(view.type === undefined || wide
        ? []
        : [
            {
              key: 'type',
              label: t(`transactions.filter.types.${view.type}`),
            },
          ]),
      ...categoryChips(view.categories, allCategories),
      ...view.accounts.flatMap((id) => {
        const account = allAccounts.find((a) => a.id === id);
        return account === undefined
          ? []
          : [{ key: `account:${id}`, label: account.name }];
      }),
      ...(view.deleted
        ? [{ key: 'deleted', label: t('transactions.filter.deleted') }]
        : []),
    ];
  }, [view, wide, allCategories, allAccounts]);
  const filterCount = chips.filter((chip) => chip.key !== 'q').length;

  const removeChip = (key: string) => {
    if (key === 'q') change({ q: undefined });
    else if (key === 'payee') change({ payee: undefined });
    else if (key === 'type') change({ type: undefined });
    else if (key === 'deleted') change({ deleted: false });
    else if (key.startsWith('category:') && allCategories !== undefined) {
      change({
        categories: removeCategory(
          view.categories,
          allCategories,
          key.slice('category:'.length),
        ),
      });
    } else if (key.startsWith('account:')) {
      const id = key.slice('account:'.length);
      change({ accounts: view.accounts.filter((a) => a !== id) });
    }
  };

  const pages = list.data?.pages;
  const todayDate = today.data?.today;
  const model = useMemo(() => {
    if (pages === undefined || allAccounts === undefined) return undefined;
    if (allCategories === undefined) return undefined;
    return sections({
      transactions: pages.flatMap((page) => page.transactions),
      accounts: allAccounts,
      categories: allCategories,
      group: view.group,
      sort: view.sort,
      groups: pages[0]?.groups ?? [],
      dayTotals: pages.flatMap((page) => page.dayTotals),
      today: todayDate,
      locale,
    });
  }, [pages, allAccounts, allCategories, view.group, view.sort, todayDate]);

  // A filter or search can hide entries of a day it shows, a deleted entry
  // has no place to move to, and only the newest-first order lists a day the
  // way moves read it: no moves then.
  const moveBlocked = reorderBlocked(view);
  const dayRows = useMemo(
    () => reorderableDays(model ?? [], view.group, list.hasNextPage),
    [model, view.group, list.hasNextPage],
  );
  const movable = useMemo(
    () => (moveBlocked ? new Set<string>() : dayRows),
    [moveBlocked, dayRows],
  );
  const dayMove = useDayMove(
    (id) =>
      model?.flatMap((section) => section.rows).find((row) => row.id === id)
        ?.title ?? '',
  );

  const select = (entry: string | undefined, replace = false) => {
    change({ entry }, replace);
  };
  const clear = () => {
    change({
      q: undefined,
      payee: undefined,
      type: undefined,
      categories: [],
      accounts: [],
      deleted: false,
    });
  };
  // From 1000 px the first entry is open by default (replacing the address,
  // so Back skips it). The list context is everything that shapes the list,
  // so a new filter, period or sort starts afresh; a cleared selection
  // stays cleared within one.
  const firstEntry = model?.find((section) => section.rows.length > 0)?.rows[0]
    ?.id;
  const context = JSON.stringify({ ...view, entry: undefined });
  useAutoSelectFirst({
    selected: view.entry,
    first: firstEntry,
    context,
    select: useCallback(
      (id: string) => {
        change({ entry: id }, true);
      },
      [change],
    ),
  });
  const title = t('transactions.list.title');
  const figures = useMemo(
    () => (pages?.[0] === undefined ? [] : summaryParts(pages[0].totals)),
    [pages],
  );
  // The figures share the title's line when that has room for all of them.
  const phone = width < 600;
  const subtitle = figures
    .map((part) => (part.valueFirst === true ? part.value : summaryText(part)))
    .join(' · ');
  const titled =
    room >=
    LIST_CHROME +
      charsOf(
        `${title}${subtitle}${t(`transactions.list.group.${view.group}`)}`,
      ).length;
  const failed =
    today.isError ||
    cycles.isError ||
    accounts.isError ||
    categories.isError ||
    list.isError;

  let body;
  if (failed) {
    body = (
      <div role="alert" className="flex items-center gap-2 px-pad py-2">
        <span className="text-negative">{t('transactions.list.failed')}</span>
        <Button
          onPress={() => {
            void today.refetch();
            void cycles.refetch();
            void accounts.refetch();
            void categories.refetch();
            void list.refetch();
          }}
        >
          {t('transactions.list.retry')}
        </Button>
      </div>
    );
  } else if (range === null) {
    body = (
      <EmptyState
        title={t('transactions.list.noEarlierCycle')}
        hint={t('transactions.list.emptyFilteredHint')}
      />
    );
  } else if (model === undefined || pages === undefined) {
    body = (
      <div aria-busy="true" className="grid gap-2 px-pad py-2.5">
        {Array.from({ length: 8 }, (_, i) => (
          <Skeleton
            key={i}
            width={i % 2 === 0 ? '90%' : '70%'}
            height="0.75rem"
          />
        ))}
      </div>
    );
  } else {
    body = (
      <EntryList
        summary={
          titled
            ? []
            : // The title's own line has the count.
              figures.slice(1)
        }
        sections={model}
        selectedId={view.entry}
        filtered={hidesDayEntries(view)}
        onSelect={select}
        onClear={clear}
        hasMore={list.hasNextPage}
        loadingMore={list.isFetchingNextPage}
        onLoadMore={() => {
          if (!list.isFetchingNextPage) void list.fetchNextPage();
        }}
        movable={movable}
        moving={dayMove.busy}
        onMove={dayMove.move}
      />
    );
  }

  const steps = stepsFor(model ?? [], dayRows, view.entry);
  const detail = (bare: boolean) =>
    view.entry === undefined ? null : (
      <EntryDetail
        entryId={view.entry}
        bare={bare}
        order={
          steps === null
            ? undefined
            : {
                ...steps,
                busy: dayMove.busy,
                blocked: moveBlocked,
                onMove: dayMove.move,
              }
        }
        onOpen={select}
      />
    );
  return (
    <>
      {menuCategories === undefined || menuAccounts === undefined ? null : (
        <TransactionsToolbar
          view={view}
          accounts={menuAccounts}
          categories={menuCategories}
          filterCount={filterCount}
          onChange={change}
        />
      )}
      <div className="flex min-h-full flex-col wide:h-full wide:min-h-0 [&>:last-child]:flex-1">
        <ChipBar chips={chips} onRemove={removeChip} onClear={clear} />
        <Split
          fill
          list={
            <div
              ref={listRef}
              className="flex min-h-full flex-col wide:min-h-0 wide:flex-1 [&>*]:flex-1"
            >
              <Tile
                title={title}
                subtitle={
                  titled
                    ? subtitle
                    : phone
                      ? [
                          t(`transactions.list.period.${view.period}`),
                          ...figures.slice(0, 1).map((part) => part.value),
                        ].join(' · ')
                      : figures[0]?.value
                }
                primary
                actions={<ListMenus view={view} onChange={change} />}
                className="min-h-full wide:min-h-0 wide:flex-1"
                bodyClassName="px-0 pb-0"
                scroll={t('transactions.list.scroll')}
              >
                {dayMove.problem === null ? null : (
                  <p role="alert" className="px-pad py-2 text-negative">
                    {dayMove.problem}
                  </p>
                )}
                <p role="status" className="sr-only">
                  {dayMove.announcement}
                </p>
                {body}
              </Tile>
            </div>
          }
          detail={
            wide
              ? (detail(false) ?? (
                  <Tile
                    title={t('transactions.list.detail')}
                    className="h-full wide:min-h-0 wide:flex-1"
                  >
                    <EmptyState
                      title={t('transactions.list.pick')}
                      hint={t('transactions.list.pickHint')}
                    />
                  </Tile>
                ))
              : null
          }
        />
      </div>
      {wide ? null : (
        <Sheet
          isOpen={view.entry !== undefined}
          onOpenChange={(open) => {
            if (!open) select(undefined);
          }}
          title={t('transactions.list.detail')}
          closeLabel={t('transactions.list.closeDetail')}
        >
          {detail(true)}
        </Sheet>
      )}
    </>
  );
}
