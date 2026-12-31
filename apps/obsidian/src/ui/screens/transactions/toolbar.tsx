import type { AccountView, CategoryView } from '@allotr/shared';
import { useEffect, useMemo, useState } from 'react';
import { Input, SearchField } from 'react-aria-components';
import { ToggleGroup } from '@/components/buttons';
import {
  MenuButton,
  MenuCheckItem,
  MenuRadioItem,
  MenuSection,
} from '@/components/menu';
import { useFrameWidth } from '@/components/use-frame-width';
import {
  IconCalendar2Line,
  IconFilter3Line,
  IconSearchLine,
} from '@/generated/icons';
import { categoryTree } from '@/features/settings/categories-model';
import { t } from '@/messages/t';
import { StripControls } from '@/shell/strip-controls';
import { onFilterMenuRequest } from '@/shell/filter-menu';
import { applyFilterKeys, DELETED_KEY, filterKeys } from './filter-model.ts';
import {
  GROUPS,
  PERIODS,
  SORTS,
  TYPES,
  type Period,
  type TransactionsView,
} from './search-params.ts';

// The title strip's controls (docs/ui.md §6): search, period and filter as
// full-height strip buttons; below 600 px they show only their icons. Group
// by and sort sit in the entries tile's title bar.

const SEARCH_DELAY_MS = 300;

/** The one key of a single-selection menu, ignoring an empty selection. */
function onlyKey(keys: 'all' | Set<unknown>): string | undefined {
  if (keys === 'all') return undefined;
  const [key] = [...keys];
  return typeof key === 'string' ? key : undefined;
}

export function TransactionsToolbar({
  view,
  accounts,
  categories,
  filterCount,
  onChange,
}: {
  view: TransactionsView;
  accounts: readonly AccountView[];
  categories: readonly CategoryView[];
  /** How many filters are active, for the badge. */
  filterCount: number;
  onChange: (next: Partial<TransactionsView>) => void;
}) {
  const wide = useFrameWidth() >= 1000;
  const [filterOpen, setFilterOpen] = useState(false);
  const [text, setText] = useState(view.q ?? '');
  const [seenQ, setSeenQ] = useState(view.q);
  // The URL is the source of truth (a chip, back, a link): follow it.
  if (seenQ !== view.q) {
    setSeenQ(view.q);
    setText(view.q ?? '');
  }
  // Typing is debounced into the URL.
  useEffect(() => {
    if (text.trim() === (view.q ?? '')) return;
    const timer = window.setTimeout(() => {
      onChange({ q: text.trim() === '' ? undefined : text.trim() });
    }, SEARCH_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [text, view.q, onChange]);

  useEffect(
    () =>
      onFilterMenuRequest(() => {
        setFilterOpen(true);
      }),
    [],
  );

  const tree = useMemo(() => categoryTree(categories), [categories]);
  const selected = filterKeys(view);
  const open = accounts.filter((a) => !a.archived);

  return (
    <StripControls>
      <SearchField
        aria-label={t('transactions.list.search')}
        value={text}
        onChange={setText}
        className="relative flex min-w-0 flex-1 items-center bg-canvas text-text-muted"
      >
        <IconSearchLine
          aria-hidden="true"
          className="pointer-events-none absolute left-pad size-4"
        />
        <Input
          placeholder={t('transactions.list.search')}
          className="h-full min-w-0 flex-1 truncate bg-canvas pr-2 pl-10 text-text outline-none placeholder:text-text-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
        />
      </SearchField>
      {wide ? (
        // The quickest filter: narrower frames keep it in the filter menu.
        <ToggleGroup
          label={t('transactions.filter.type')}
          value={view.type ?? 'all'}
          options={[
            { id: 'all' as const, label: t('transactions.filter.all') },
            ...TYPES.map((id) => ({
              id,
              label: t(`transactions.filter.types.${id}`),
            })),
          ]}
          onChange={(id) => {
            onChange({ type: id === 'all' ? undefined : id });
          }}
          className="h-full shrink-0 flex-nowrap bg-canvas [&>button]:h-full [&>button:not([data-selected])]:bg-canvas [&>button:not([data-selected]):hover]:bg-card"
        />
      ) : null}
      <MenuButton
        variant="strip"
        chevron={false}
        label={t('transactions.list.period.label')}
        value={t(`transactions.list.period.${view.period}`)}
        icon={IconCalendar2Line}
        selectionMode="single"
        selectedKeys={new Set([view.period])}
        onSelectionChange={(keys) => {
          const next = onlyKey(keys);
          const period = PERIODS.find((p) => p === next);
          if (period !== undefined) onChange({ period });
        }}
      >
        {PERIODS.map((period: Period) => (
          <MenuRadioItem
            key={period}
            id={period}
            label={t(`transactions.list.period.${period}`)}
          />
        ))}
      </MenuButton>
      <MenuButton
        variant="strip"
        chevron={false}
        label={t('transactions.filter.label')}
        {...(filterCount > 0 ? { badge: String(filterCount) } : {})}
        icon={IconFilter3Line}
        className={filterCount > 0 ? 'text-primary hover:text-primary' : ''}
        open={filterOpen}
        onOpenChange={setFilterOpen}
        selectionMode="multiple"
        selectedKeys={selected}
        onSelectionChange={(keys) => {
          if (keys === 'all') return;
          const next = applyFilterKeys(
            view,
            new Set([...keys].map(String)),
            tree.expense.concat(tree.income, tree.transfer),
          );
          onChange({
            type: next.type,
            categories: next.categories,
            accounts: next.accounts,
            deleted: next.deleted,
          });
        }}
      >
        <MenuSection title={t('transactions.filter.type')}>
          {TYPES.map((type) => (
            <MenuRadioItem
              key={type}
              id={`type:${type}`}
              label={t(`transactions.filter.types.${type}`)}
            />
          ))}
        </MenuSection>
        {/* Before the long lists, where it is seen without scrolling. */}
        <MenuSection title={t('transactions.filter.show')}>
          <MenuCheckItem
            id={DELETED_KEY}
            label={t('transactions.filter.deleted')}
          />
        </MenuSection>
        <MenuSection title={t('transactions.filter.categories')}>
          {[...tree.expense, ...tree.income, ...tree.transfer].flatMap(
            (node) => [
              <MenuCheckItem
                key={node.category.id}
                id={`category:${node.category.id}`}
                label={node.category.name}
                named
              />,
              ...node.children.map((child) => (
                <MenuCheckItem
                  key={child.id}
                  id={`category:${child.id}`}
                  label={child.name}
                  named
                  indent
                />
              )),
            ],
          )}
        </MenuSection>
        <MenuSection title={t('transactions.filter.accounts')}>
          {open.map((account) => (
            <MenuCheckItem
              key={account.id}
              id={`account:${account.id}`}
              label={account.name}
              named
            />
          ))}
        </MenuSection>
      </MenuButton>
    </StripControls>
  );
}

/** The entries tile's title-bar menus: `group day ▾` and `sort ▾`. */
export function ListMenus({
  view,
  onChange,
}: {
  view: TransactionsView;
  onChange: (next: Partial<TransactionsView>) => void;
}) {
  const narrow = useFrameWidth() < 400;
  return (
    <>
      <MenuButton
        label={t('transactions.list.group.label')}
        labelHidden={narrow}
        value={t(`transactions.list.group.${view.group}`)}
        selectionMode="single"
        selectedKeys={new Set([view.group])}
        onSelectionChange={(keys) => {
          const next = onlyKey(keys);
          const group = GROUPS.find((g) => g === next);
          if (group !== undefined) onChange({ group });
        }}
      >
        {GROUPS.map((group) => (
          <MenuRadioItem
            key={group}
            id={group}
            label={t(`transactions.list.group.${group}`)}
          />
        ))}
      </MenuButton>
      <MenuButton
        label={t('transactions.list.sort.label')}
        selectionMode="single"
        selectedKeys={new Set([view.sort])}
        onSelectionChange={(keys) => {
          const next = onlyKey(keys);
          const sort = SORTS.find((s) => s === next);
          if (sort !== undefined) onChange({ sort });
        }}
      >
        {SORTS.map((sort) => (
          <MenuRadioItem
            key={sort}
            id={sort}
            label={t(`transactions.list.sort.${sort}`)}
          />
        ))}
      </MenuButton>
    </>
  );
}
