import { replaceEqualDeep } from '@tanstack/react-query';
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  type KeyboardEvent,
} from 'react';
import {
  Button as AriaButton,
  GridList,
  GridListItem,
  useDragAndDrop,
} from 'react-aria-components';
import { Amount, type AmountKind } from '@/components/amount';
import { Button, Chip, Tag } from '@/components/buttons';
import { Toolbar } from '@/components/layout';
import { Row, type RowProps } from '@/components/row';
import { chars, amountTrack, type RowColumn } from '@/components/row-columns';
import { CategoryIcon, EmptyState } from '@/components/states';
import { useFrameWidth } from '@/components/use-frame-width';
import { IconFilter3Line, IconMoneyDollarCircleLine } from '@/generated/icons';
import { useRevealSelected, WIDE_FROM } from '@/lib/auto-select';
import { seriesNumber } from '@/lib/category-style';
import { useIsFresh } from '@/lib/fresh-entry';
import { cn } from '@/lib/utils';
import { t } from '@/messages/t';
import type { FilterChip } from './filter-model.ts';
import {
  amountWidth,
  namesWidth,
  summaryLines,
  summaryText,
  type SummaryPart,
  type TxRow,
  type TxSection,
} from './list-model.ts';
import { dropMove, type Move } from './reorder-model.ts';

/** The frame width from which names get the wider columns. */
const ROOMY_FROM = 1400;

const ICON = 'calc(var(--u) * 2)';

/** What the rows of a list ask of its columns, in cubes. */
type Needs = Readonly<{
  amount: number;
  category: number;
  account: number;
  /** `from → to`, over the category and the account. */
  move: number;
  /** Whether any entry has a time of day. */
  timed: boolean;
}>;

function needsOf(sections: readonly TxSection[]): Needs {
  const rows = sections.flatMap((section) => section.rows);
  const entries = rows.filter((row) => !isMove(row));
  return {
    amount: amountWidth(rows),
    category: namesWidth(entries.map((row) => row.categoryShort ?? '')),
    account: namesWidth(entries.map((row) => row.account)),
    move: namesWidth(rows.filter(isMove).map((row) => row.account)),
    timed: rows.some((row) => row.time !== null),
  };
}

const within = (least: number, value: number, most: number) =>
  Math.min(most, Math.max(least, value));

/**
 * A row's columns: time, icon, title, category, account, amount. Time and
 * category go below 600 px, the account below 1000 px, and there is no time
 * when no entry has one. The category and account are as wide as the longest
 * in the list, up to a limit, and the amount as the widest, so every column
 * lines up from row to row; the title has the rest.
 */
function rowColumns(
  { amount, category, account, move, timed }: Needs,
  roomy: boolean,
) {
  const accounts = within(8, account, roomy ? 16 : 13);
  const categories = within(
    10,
    Math.max(category, move - accounts - 1),
    roomy ? 26 : 22,
  );
  const money = amountTrack(Math.max(9, amount));
  const lead: readonly RowColumn[] = [
    ...(timed ? [{ width: chars(5), from: 'medium' } as const] : []),
    { width: ICON },
    { width: 'minmax(0, 1fr)' },
  ];
  return {
    entry: [
      ...lead,
      { width: chars(categories), at: { medium: chars(22) }, from: 'medium' },
      { width: chars(accounts), from: 'wide' },
      { width: money, at: { compact: 'auto' } },
    ],
    // Money moved between accounts has no category: the two accounts take
    // both columns.
    move: [
      ...lead,
      {
        width: chars(categories + 1 + accounts),
        at: { medium: chars(22) },
        from: 'medium',
      },
      { width: money, at: { compact: 'auto' } },
    ],
  } satisfies Record<string, readonly RowColumn[]>;
}
type Columns = ReturnType<typeof rowColumns> & Readonly<{ timed: boolean }>;

function kindOf(row: TxRow): AmountKind {
  if (row.moves) return 'transfer';
  return (row.amount?.amountMinor ?? 0) < 0 ? 'expense' : 'income';
}

/** An entry with no category of its own, between two accounts. */
const isMove = (row: TxRow) => row.moves && row.categoryShort === null;

// A day can hold many rows: selecting one draws again that one and the one
// left, not the day.
const EntryCells = memo(function EntryCells({
  row,
  selected,
  columns,
  className,
  ...rest
}: {
  row: TxRow;
  selected: boolean;
  columns: Columns;
} & Pick<RowProps, 'onPress' | 'className'>) {
  const fresh = useIsFresh(row.id);
  const colour =
    row.style === null ? undefined : seriesNumber(row.style.colour);
  const move = isMove(row);
  const aside = move ? row.account : row.categoryShort;
  const cells = [
    ...(columns.timed
      ? [
          <span key="time" className="text-text-muted">
            {row.time}
          </span>,
        ]
      : []),
    row.style?.icon == null ? (
      <IconMoneyDollarCircleLine
        key="icon"
        aria-hidden="true"
        className="block size-4 text-text-muted"
      />
    ) : (
      <CategoryIcon
        key="icon"
        name={row.style.icon}
        className="block"
        {...(colour === undefined ? {} : { color: colour })}
      />
    ),
    <span key="payee" className="flex min-w-0 items-center gap-2">
      <span
        className="min-w-0 truncate font-ui"
        title={row.detail === null ? row.title : `${row.title} · ${row.detail}`}
      >
        <span
          data-name=""
          className={cn(
            (row.deleted || row.undo) && 'text-text-muted',
            row.deleted && 'line-through',
          )}
        >
          {row.title}
        </span>
        {row.detail === null ? null : (
          <span className="text-text-muted"> {row.detail}</span>
        )}
        {aside === null || aside === row.title ? null : (
          // The category column is gone on a phone: keep it as a muted tail.
          <span className="hidden text-text-muted compact:inline">
            {row.detail === null ? ' ' : ' · '}
            {aside}
          </span>
        )}
      </span>
      {row.deleted ? (
        <Tag className="shrink-0">{t('transactions.list.deletedTag')}</Tag>
      ) : null}
      {row.bill === null ? null : (
        <Tag className="shrink-0">{t('transactions.list.billTag')}</Tag>
      )}
      {row.link === null ? null : (
        <Tag className="shrink-0">{t(`withdrawalLinks.tag.${row.link}`)}</Tag>
      )}
    </span>,
    <span
      key="aside"
      className="font-ui text-text-muted"
      title={(move ? row.account : row.category) ?? undefined}
    >
      {aside}
    </span>,
    ...(move
      ? []
      : [
          <span
            key="account"
            className="font-ui text-text-muted"
            title={row.account}
          >
            {row.account}
          </span>,
        ]),
    row.amount === null ? null : (
      <span key="amount" className="block text-right">
        <Amount
          amount={row.amount}
          kind={kindOf(row)}
          // Neither counts any more: together they come to nothing.
          {...(row.deleted || row.undo ? { className: 'text-text-muted' } : {})}
        />
      </span>
    ),
  ];
  return (
    <Row
      {...rest}
      className={cn(className, fresh && 'row-fresh')}
      columns={move ? columns.move : columns.entry}
      selected={selected}
      cells={cells}
    />
  );
});

const EntryRow = memo(function EntryRow({
  row,
  selected,
  columns,
  onSelect,
}: {
  row: TxRow;
  selected: boolean;
  columns: Columns;
  onSelect: (id: string) => void;
}) {
  return (
    <div className="cv-row scroll-mt-10" data-entry={row.id}>
      <EntryCells
        row={row}
        columns={columns}
        selected={selected}
        onPress={() => {
          onSelect(row.id);
        }}
      />
    </div>
  );
});

/**
 * One day's rows as a list that can be reordered (docs/ui.md §5, moving
 * items): drag a row with the mouse, long-press then drag on touch, or
 * focus a row, press → to reach its drag key and use the arrows. There is
 * no visible handle. The entry's own detail has move up and move down.
 */
function MovableDay({
  label,
  rows,
  columns,
  selectedId,
  busy,
  onSelect,
  onMove,
}: {
  label: string;
  rows: readonly TxRow[];
  columns: Columns;
  selectedId: string | undefined;
  busy: boolean;
  onSelect: (id: string) => void;
  onMove: (move: Move) => void;
}) {
  const ids = rows.map((row) => row.id);
  const { dragAndDropHooks } = useDragAndDrop({
    isDisabled: busy,
    getItems: (keys) => [...keys].map((key) => ({ 'text/plain': String(key) })),
    onReorder: (event) => {
      const move = dropMove(
        ids,
        new Set([...event.keys].map(String)),
        String(event.target.key),
        event.target.dropPosition === 'before' ? 'before' : 'after',
      );
      if (move !== null) onMove(move);
    },
  });
  return (
    <GridList
      aria-label={label}
      dragAndDropHooks={dragAndDropHooks}
      selectionMode="single"
      disallowEmptySelection
      // Letters are keys of the screen (`e` edits), not a search by name.
      disallowTypeAhead
      selectedKeys={selectedId === undefined ? [] : [selectedId]}
      onSelectionChange={(keys) => {
        const [first] = keys === 'all' ? [] : [...keys];
        if (first !== undefined) onSelect(String(first));
      }}
    >
      {rows.map((row) => (
        <GridListItem
          key={row.id}
          id={row.id}
          textValue={row.title}
          data-entry={row.id}
          className="press relative block scroll-mt-10 cursor-pointer outline-none data-[dragging]:bg-card data-[drop-target]:bg-card"
        >
          <AriaButton
            slot="drag"
            className="sr-only focus-visible:not-sr-only focus-visible:absolute focus-visible:top-0 focus-visible:right-0 focus-visible:z-10 focus-visible:bg-raised focus-visible:px-2 focus-visible:text-primary"
          >
            ↕
          </AriaButton>
          <EntryCells
            className="cv-row"
            row={row}
            columns={columns}
            selected={row.id === selectedId}
          />
        </GridListItem>
      ))}
    </GridList>
  );
}

/** The chip bar above the list: one chip per active filter, and a clear. */
export function ChipBar({
  chips,
  onRemove,
  onClear,
}: {
  chips: readonly FilterChip[];
  onRemove: (key: string) => void;
  onClear: () => void;
}) {
  if (chips.length === 0) return null;
  return (
    <Toolbar role="group" aria-label={t('transactions.list.chips')}>
      <IconFilter3Line aria-hidden="true" className="size-4 shrink-0" />
      {chips.map((chip) => (
        <Chip
          key={chip.key}
          kind={chipKind(chip.key)}
          label={chip.label}
          removeLabel={t('transactions.filter.remove', { label: chip.label })}
          onRemove={() => {
            onRemove(chip.key);
          }}
        />
      ))}
      <Button onPress={onClear}>{t('transactions.list.clear')}</Button>
    </Toolbar>
  );
}

/** The muted word before a chip's value; search and payee name themselves. */
function chipKind(key: string): string | undefined {
  if (key === 'type') return t('transactions.filter.kinds.type');
  if (key.startsWith('category:'))
    return t('transactions.filter.kinds.category');
  if (key.startsWith('account:')) return t('transactions.filter.kinds.account');
  return undefined;
}

interface SectionProps {
  section: TxSection;
  columns: Columns;
  selectedId: string | undefined;
  movable: boolean;
  busy: boolean;
  onSelect: (id: string) => void;
  onMove: (move: Move) => void;
}

/**
 * One day or category. A long list has hundreds of them, so one draws again
 * only when something in it changed, not with every selection or page.
 */
const Section = memo(function Section({
  section,
  columns,
  selectedId,
  movable,
  busy,
  onSelect,
  onMove,
}: SectionProps) {
  return (
    <section aria-label={section.title ?? t('transactions.list.title')}>
      {section.title === null ? null : (
        // A thin `chrome` line keeps a day apart from the one before. The
        // header covers the pane's edge as it sticks, so it draws its own.
        <h3 className="edge sticky top-0 z-[1] flex h-7 items-center gap-2 border-t-2 bg-canvas px-pad text-text-muted">
          <span className="min-w-0 flex-1 truncate">
            {section.relative == null ? null : (
              <>
                <b className="font-semibold text-text">
                  {t(`transactions.list.relative.${section.relative}`)}
                </b>{' '}
              </>
            )}
            <span
              className={cn(
                section.relative == null && 'font-semibold text-text',
              )}
            >
              {section.heading ?? section.title}
            </span>
          </span>
          {section.total === null ? null : (
            <span className="shrink-0">{section.total}</span>
          )}
        </h3>
      )}
      {movable ? (
        <MovableDay
          label={t('transactions.reorder.day', {
            day: section.title ?? '',
          })}
          rows={section.rows}
          columns={columns}
          selectedId={selectedId}
          busy={busy}
          onSelect={onSelect}
          onMove={onMove}
        />
      ) : (
        section.rows.map((row) => (
          <EntryRow
            key={row.id}
            row={row}
            columns={columns}
            selected={row.id === selectedId}
            onSelect={onSelect}
          />
        ))
      )}
    </section>
  );
}, sameSection);

function shallowEqual<T extends object>(a: T, b: T): boolean {
  return (Object.keys(a) as (keyof T)[]).every((key) => a[key] === b[key]);
}

function sameSection(
  { section: before, ...propsBefore }: SectionProps,
  { section: after, ...propsAfter }: SectionProps,
): boolean {
  return (
    shallowEqual(propsBefore, propsAfter) &&
    // Each page builds the rows anew, so they are compared by what they say.
    replaceEqualDeep(before, after) === before
  );
}

const STEPS: Readonly<Record<string, (at: number, last: number) => number>> = {
  ArrowDown: (at) => at + 1,
  ArrowUp: (at) => at - 1,
  Home: () => 0,
  End: (_, last) => last,
};

/**
 * ↑ ↓ Home and End over the whole list, whatever the days in between. A day
 * is a list of its own for moving entries, and would stop at its last row.
 */
function moveFocus(
  event: KeyboardEvent<HTMLElement>,
  onArrive: (id: string) => void,
) {
  const step = STEPS[event.key];
  if (step === undefined || event.ctrlKey || event.metaKey || event.altKey)
    return;
  const from = event.target as HTMLElement;
  // Only a row itself: its drag key has arrows of its own.
  if (!from.matches('[data-entry], [data-entry] > button')) return;
  const rows = [
    ...event.currentTarget.querySelectorAll<HTMLElement>('[data-entry]'),
  ];
  const at = rows.findIndex((row) => row.contains(from));
  const next = rows[step(at, rows.length - 1)];
  event.preventDefault();
  event.stopPropagation();
  if (next === undefined || next.dataset['entry'] === undefined) return;
  (next.querySelector<HTMLElement>(':scope > button') ?? next).focus();
  onArrive(next.dataset['entry']);
}

export function EntryList({
  summary,
  sections,
  selectedId,
  filtered,
  onSelect,
  onClear,
  hasMore,
  loadingMore,
  onLoadMore,
  movable,
  moving,
  onMove,
}: {
  /** The figures, when the title line has no room for them. */
  summary: readonly SummaryPart[];
  sections: readonly TxSection[];
  selectedId: string | undefined;
  filtered: boolean;
  /** `replace` when the keyboard passes by, so Back skips those entries. */
  onSelect: (id: string, replace?: boolean) => void;
  onClear: () => void;
  hasMore: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
  /** The days whose rows can be dragged (section keys). */
  movable: ReadonlySet<string>;
  moving: boolean;
  onMove: (move: Move) => void;
}) {
  const sentinel = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const width = useFrameWidth();
  const roomy = width >= ROOMY_FROM;
  const needs = useMemo(() => needsOf(sections), [sections]);
  // The same object until a width changes, so the sections do not draw again.
  const { amount, category, account, move, timed } = needs;
  const columns = useMemo<Columns>(
    () => ({
      ...rowColumns({ amount, category, account, move, timed }, roomy),
      timed,
    }),
    [amount, category, account, move, timed, roomy],
  );
  // The same two functions for every section and every draw.
  const latest = useRef({ onSelect, onMove });
  useEffect(() => {
    latest.current = { onSelect, onMove };
  });
  const selectRow = useCallback((id: string) => {
    latest.current.onSelect(id);
  }, []);
  const moveRow = useCallback((move: Move) => {
    latest.current.onMove(move);
  }, []);
  useRevealSelected(root, selectedId);
  useEffect(() => {
    const el = sentinel.current;
    if (el === null || !hasMore || typeof IntersectionObserver === 'undefined')
      return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting === true) onLoadMore();
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, [hasMore, onLoadMore, sections]);

  if (sections.every((s) => s.rows.length === 0))
    return (
      <EmptyState
        title={t(
          filtered
            ? 'transactions.list.emptyFiltered'
            : 'transactions.list.empty',
        )}
        hint={t(
          filtered
            ? 'transactions.list.emptyFilteredHint'
            : 'transactions.list.emptyHint',
        )}
        action={
          filtered ? (
            <Button onPress={onClear}>{t('transactions.list.clear')}</Button>
          ) : undefined
        }
      />
    );
  return (
    <div
      ref={root}
      onKeyDownCapture={(event) => {
        moveFocus(event, (id) => {
          // Below 1000 px a selection opens a sheet, so there it waits for ⏎.
          if (width >= WIDE_FROM) onSelect(id, true);
        });
      }}
    >
      {summary.length === 0 ? null : (
        <div className="px-pad pb-1 text-text-muted">
          {summaryLines(summary).map((line) => (
            <p
              key={line[0]?.key}
              className="flex flex-wrap gap-x-4 compact:gap-x-2"
            >
              {line.map((part) => (
                <span key={part.key}>{summaryText(part)}</span>
              ))}
            </p>
          ))}
        </div>
      )}
      {sections.map((section) => (
        <Section
          key={section.key}
          section={section}
          columns={columns}
          // Only the open entry's own section draws again as it changes.
          selectedId={
            section.rows.some((row) => row.id === selectedId)
              ? selectedId
              : undefined
          }
          movable={movable.has(section.key)}
          busy={moving}
          onSelect={selectRow}
          onMove={moveRow}
        />
      ))}
      {hasMore ? (
        <div ref={sentinel} className="border-t-2 px-pad py-1">
          <Button isDisabled={loadingMore} onPress={onLoadMore}>
            {t(
              loadingMore
                ? 'transactions.list.loadingMore'
                : 'transactions.list.more',
            )}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
