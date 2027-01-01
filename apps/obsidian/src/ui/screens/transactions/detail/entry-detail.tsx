import { ButtonLink } from '@/components/button-link';
import {
  useMutation,
  useQuery,
  useQueryClient,
  queryOptions,
} from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import type {
  CategoryView,
  LocalDate,
  Money,
  TransactionDetailView,
  TransactionView,
} from '@allotr/shared';
import { Amount } from '@/components/amount';
import { Bar, SkeletonTile } from '@/components/bars';
import { Button, Tag } from '@/components/buttons';
import { Fact, Facts, SectionHead } from '@/components/facts';
import { Tile } from '@/components/layout';
import { MenuButton, MenuItem, MenuSection } from '@/components/menu';
import { PixelAmount } from '@/components/pixels';
import { Row } from '@/components/row';
import { chars, amountTrack, type RowColumn } from '@/components/row-columns';
import {
  IconArrowDownLine,
  IconArrowRightSLine,
  IconArrowUpLine,
  IconMore2Line,
} from '@/generated/icons';
import { useEntryKeys } from '@/features/ledger/use-entry-keys';
import { rateText } from '@/features/ledger/format';
import {
  formatDay,
  formatTerminalDate,
  formatTerminalDay,
} from '@/features/today/format';
import { useBillLink } from '@/features/bill-match/use-bill-link';
import { ledgerRows } from '@/features/ledger/rows';
import { isEditable } from '@/features/ledger/edit-draft';
import { sidesOfEntry, unsettledBy } from '@/features/ledger/reconciled';
import { call } from '@/lib/api';
import { budgetsQuery } from '@/lib/budgets';
import {
  dismissEntryNotices,
  postEntryNotices,
  useEntryNotices,
} from '@/lib/entry-notices';
import { endpoints } from '@/lib/endpoints';
import {
  allAccountsQuery,
  allCategoriesQuery,
  entryQuery,
  entryQueryKeys,
  restoreTransaction,
  reverseTransaction,
  revertTransaction,
  todayQuery,
} from '@/lib/ledger';
import { formatMoney } from '@/lib/format-money';
import { describeProblem, errorMessage } from '@/lib/problem';
import { cn } from '@/lib/utils';
import { t } from '@/messages/t';
import { BillSuggestion } from './bill-section.tsx';
import { RecurringSheet } from '@/screens/budget/recurring-sheet.tsx';
import { CoverSheet } from './cover-sheet.tsx';
import {
  coverLine,
  coverParts,
  type CoverLine,
  entryDetail,
  isCovered,
  largestOf,
  type EntryDetailModel,
} from './detail-model.ts';
import { EditSheet } from './edit-sheet.tsx';
import {
  useWithdrawalLinks,
  WithdrawalLinksSection,
} from './withdrawal-links-section.tsx';
import { IouSheet } from './iou-sheet.tsx';
import { ReconciledNotice } from './reconciled-notice.tsx';
import { RefundsSection, useRefunds } from './refunds-section.tsx';
import { entryDay, relativeDay } from '../list-model.ts';
import type { Move } from '../reorder-model.ts';
import { barFraction } from '@/shell/summary-math';

const locale = 'en';

/**
 * One entry in full (docs/ui.md §6): what it is, its budget and cover, its
 * history and other entries from the same payee, then the actions. The list
 * renders it in the pane (≥ 1000 px) or in a sheet and owns the selection;
 * `onOpen` selects another entry (a version, a copy, the edited entry).
 */
export function EntryDetail({
  entryId,
  onOpen,
  order,
  bare = false,
}: {
  entryId: string;
  /** Selects another entry (a version, a copy, the edited entry). */
  onOpen: (id: string) => void;
  /** The entry's place in its day, when the list can move it. */
  order?: DayOrder | undefined;
  /** In a sheet: the body only, the sheet's title names the entry. */
  bare?: boolean;
}) {
  const entry = useQuery(entryQuery(entryId));
  const accounts = useQuery(allAccountsQuery);
  const categories = useQuery(allCategoriesQuery);

  if (entry.isError || accounts.isError || categories.isError) {
    const failed = (
      <div role="alert" className="flex flex-col items-start gap-2 py-3">
        <p>{t('transactionDetail.failed')}</p>
        <Button
          onPress={() => {
            void entry.refetch();
            void accounts.refetch();
            void categories.refetch();
          }}
        >
          {t('transactionDetail.retry')}
        </Button>
      </div>
    );
    return <DetailFrame bare={bare}>{failed}</DetailFrame>;
  }
  if (
    entry.data === undefined ||
    accounts.data === undefined ||
    categories.data === undefined
  ) {
    return <SkeletonTile />;
  }

  const model = entryDetail(
    entry.data,
    accounts.data.accounts,
    categories.data.categories,
  );
  return (
    <DetailFrame bare={bare}>
      <DetailBody
        entry={entry.data}
        model={model}
        categories={categories.data.categories}
        onOpen={onOpen}
        order={order}
        keys={!bare}
      />
    </DetailFrame>
  );
}

/** The `entry` tile beside the list, or a plain region in a sheet. */
function DetailFrame({
  bare,
  children,
}: {
  bare: boolean;
  children: ReactNode;
}) {
  if (bare) {
    return (
      <section
        aria-label={t('transactionDetail.title')}
        className="px-pad py-2"
      >
        {children}
      </section>
    );
  }
  return (
    <Tile
      title={t('transactionDetail.title')}
      className="h-full"
      scroll={t('transactionDetail.scroll')}
    >
      {children}
    </Tile>
  );
}

/** Moves within the entry's day; null for a step past an edge. */
export interface DayOrder {
  up: Move | null;
  down: Move | null;
  busy: boolean;
  /** A filter or search hides entries of the day, so moves are off. */
  blocked: boolean;
  onMove: (move: Move) => void;
}

function DetailBody({
  entry,
  model,
  categories,
  onOpen,
  order,
  keys,
}: {
  order: DayOrder | undefined;
  /** Beside the list: `e` and `x` act on the open entry. */
  keys: boolean;
  entry: TransactionDetailView;
  model: EntryDetailModel;
  categories: readonly CategoryView[];
  onOpen: (id: string) => void;
}) {
  const queryClient = useQueryClient();
  const [sheet, setSheet] = useState<
    'edit' | 'split' | 'iou' | 'cover' | 'repeat' | null
  >(null);
  const { row } = model;
  const refresh = () => {
    for (const queryKey of entryQueryKeys)
      void queryClient.invalidateQueries({ queryKey });
  };
  const remove = useMutation({
    mutationFn: () => reverseTransaction(entry.id),
    onSuccess: refresh,
  });
  // Only an entry whose budget did not pay it all has a cover to choose.
  const covered = coverLine(entry.budget?.lines) !== undefined;
  const restore = useMutation({
    mutationFn: () => restoreTransaction(entry.id),
    onSuccess: (copy) => {
      refresh();
      onOpen(copy.id);
    },
  });

  const amountKind =
    row.moves || row.amount === null
      ? 'transfer'
      : row.amount.amountMinor < 0
        ? 'expense'
        : 'income';
  const today = useQuery(todayQuery).data?.today;
  const accounts = useQuery(allAccountsQuery).data?.accounts ?? [];
  const editable = isEditable(entry);
  // What can be repeated: a standing income or transfer as it was typed.
  const repeatable =
    model.canEdit &&
    (entry.kind === 'transfer' ||
      (entry.kind === 'income' &&
        entry.categoryId !== null &&
        entry.refundOf === undefined &&
        entry.adjustment !== true));
  const links = useWithdrawalLinks(entry);
  const billLink = useBillLink();
  const refunds = useRefunds(entry, onOpen);
  const edit = () => {
    setSheet('edit');
  };
  const deleteEntry = () => {
    if (!remove.isPending) remove.mutate();
  };
  useEntryKeys(
    keys && sheet === null
      ? {
          ...(model.canEdit ? { e: edit } : {}),
          ...(model.canDelete ? { x: deleteEntry } : {}),
        }
      : {},
  );

  return (
    <>
      {row.amount === null ? null : (
        <PixelAmount
          amount={row.amount}
          signed={amountKind === 'income'}
          locale={locale}
          className={cn(
            amountKind === 'expense' && 'text-negative',
            amountKind === 'income' && 'text-positive',
          )}
        />
      )}
      <h3 className="mt-2 font-ui text-big wrap-anywhere">
        {model.payee ??
          entry.note ??
          row.title ??
          t(`ledger.kinds.${row.kind}`)}
        {model.deleted ? (
          <Tag tone="negative" className="ml-2 text-base">
            {t('transactionDetail.tags.deleted')}
          </Tag>
        ) : null}
        {model.edited || model.superseded ? (
          <Tag className="ml-2 text-base">
            {t(
              `transactionDetail.tags.${model.superseded ? 'superseded' : 'edited'}`,
            )}
          </Tag>
        ) : null}
      </h3>
      {model.payee === null || entry.note === null ? null : (
        <p className="font-ui wrap-anywhere text-text-muted">{entry.note}</p>
      )}
      {remove.isSuccess && model.deleted ? (
        <p role="status" className="text-text-muted">
          {t('transactionDetail.deleted')}
        </p>
      ) : null}
      {remove.isSuccess && model.deleted && entry.adjustment !== true ? (
        <ReconciledNotice
          accounts={unsettledBy(accounts, sidesOfEntry(entry), [])}
          when="done"
        />
      ) : null}

      <DroppedLinks entryId={entry.id} />

      <BillSuggestion entry={entry} />

      <EntryFacts entry={entry} model={model} today={today} />

      <div className="flex flex-wrap items-center gap-1">
        {model.canRestore ? (
          <Button
            isDisabled={restore.isPending}
            onPress={() => {
              restore.mutate();
            }}
          >
            {t('transactionDetail.actions.restore')}
          </Button>
        ) : null}
        {model.canEdit ? (
          <Button {...(keys ? { hint: 'e' } : {})} onPress={edit}>
            {t('transactionDetail.actions.edit')}
          </Button>
        ) : null}
        {repeatable ? (
          <Button
            onPress={() => {
              setSheet('repeat');
            }}
          >
            {t('recurring.repeatThis')}
          </Button>
        ) : null}
        {model.canSplit ? (
          <Button
            onPress={() => {
              setSheet('split');
            }}
          >
            {t('transactionDetail.actions.split')}
          </Button>
        ) : null}
        {model.canIou ? (
          <Button
            onPress={() => {
              setSheet('iou');
            }}
          >
            {t('transactionDetail.actions.iou')}
          </Button>
        ) : null}
        {model.canCover && covered ? (
          <Button
            onPress={() => {
              setSheet('cover');
            }}
          >
            {t('transactionDetail.actions.cover')}
          </Button>
        ) : null}
        {entry.billId === null || entry.billDueOn === undefined ? null : (
          <Button
            // An entry that paid several bills is unlinked from them all.
            aria-label={t('billMatch.unlinkOf', {
              name:
                entry.billShares === undefined
                  ? (entry.billName ?? '')
                  : entry.billShares.map((s) => s.billName).join(', '),
            })}
            isDisabled={billLink.isPending}
            onPress={() => {
              if (entry.billId === null || entry.billDueOn === undefined)
                return;
              billLink.mutate({
                kind: 'unlink',
                billId: entry.billId,
                dueOn: entry.billDueOn,
                entryId: entry.id,
              });
            }}
          >
            {t('billMatch.unlink')}
          </Button>
        )}
        {refunds.actions}
        {links.add === null ? null : (
          <Button onPress={links.add}>
            {t(`withdrawalLinks.${links.role}.action`)}
          </Button>
        )}
        {/* Kept together, so the menu never wraps to a line of its own. */}
        <span className="flex gap-1 empty:hidden">
          {model.canDelete ? (
            <Button
              kind="danger"
              {...(keys ? { hint: 'x' } : {})}
              isDisabled={remove.isPending}
              onPress={deleteEntry}
            >
              {t('transactionDetail.actions.delete')}
            </Button>
          ) : null}
          {order === undefined ? null : <OrderMenu order={order} />}
        </span>
      </div>
      {remove.isError || restore.isError ? (
        <p role="alert" className="pt-2 text-negative">
          {describeProblem(remove.error ?? restore.error).message}
        </p>
      ) : null}

      {billLink.isError ? (
        <p role="alert" className="pt-2 text-negative">
          {t('billMatch.unlinkFailed', {
            reason: errorMessage(billLink.error),
          })}
        </p>
      ) : null}

      {refunds.error === null ? null : (
        <p role="alert" className="pt-2 text-negative">
          {refunds.error}
        </p>
      )}

      <RefundsSection entry={entry} info={refunds.info} onOpen={onOpen} />

      <WithdrawalLinksSection entry={entry} links={links} onOpen={onOpen} />

      <History entry={entry} onOpen={onOpen} onChanged={refresh} />

      {model.payee === null || entry.kind !== 'expense' ? null : (
        <SamePayee
          payee={model.payee}
          entry={entry}
          amount={row.amount}
          categories={categories}
          onOpen={onOpen}
        />
      )}

      {(sheet === 'edit' || sheet === 'split') && editable ? (
        <EditSheet
          entry={entry}
          split={sheet === 'split'}
          onClose={() => {
            setSheet(null);
          }}
          onSaved={(id) => {
            setSheet(null);
            onOpen(id);
          }}
        />
      ) : null}
      {sheet === 'iou' && model.canIou ? (
        <IouSheet
          entry={entry}
          onClose={() => {
            setSheet(null);
          }}
          onSaved={(id) => {
            setSheet(null);
            onOpen(id);
          }}
        />
      ) : null}
      {refunds.sheets}
      {sheet === 'repeat' ? (
        <RecurringSheet
          repeat={entry}
          onClose={() => {
            setSheet(null);
          }}
        />
      ) : null}
      {sheet === 'cover' ? (
        <CoverSheetLoader
          entryId={entry.id}
          line={coverLine(entry.budget?.lines)}
          onClose={() => {
            setSheet(null);
          }}
        />
      ) : null}
    </>
  );
}

/**
 * What the change that made this entry could not carry to it: a withdrawal link
 * that no longer fits (ADR 0038). Said until dismissed.
 */
function DroppedLinks({ entryId }: { entryId: string }) {
  const notices = useEntryNotices(entryId);
  if (notices.length === 0) return null;
  return (
    <div
      role="status"
      aria-label={t('withdrawalLinks.dropped.title')}
      className="mt-2 flex flex-col gap-1 bg-raised p-2"
    >
      {notices.map((notice, index) => (
        <p key={index} className="font-ui">
          <Tag tone="warning"> </Tag>
          {notice.message}
        </p>
      ))}
      <Button
        className="self-start"
        onPress={() => {
          dismissEntryNotices(entryId);
        }}
      >
        {t('withdrawalLinks.dropped.dismiss')}
      </Button>
    </div>
  );
}

/** When, what for, where from, and what it did to the budget. */
function EntryFacts({
  entry,
  model,
  today,
}: {
  entry: TransactionDetailView;
  model: EntryDetailModel;
  today: LocalDate | undefined;
}) {
  const day = entryDay(entry.occurredOn, today, locale);
  const relative = relativeDay(entry.occurredOn, today);
  const rate = rateText(entry);
  const lines = entry.budget?.lines ?? [];
  const money = (amount: Money) => formatMoney(amount, 'symbol', locale);
  return (
    <Facts>
      <Fact label={t('transactionDetail.fields.date')} figure>
        {relative === null ? day : t(`transactions.list.${relative}`, { day })}
        {entry.occurredTime === null
          ? null
          : `, ${entry.occurredTime.slice(0, 5)}`}
      </Fact>
      {model.parts.map((part, index) => (
        <Fact
          key={index}
          label={index === 0 ? t('transactionDetail.fields.category') : ''}
        >
          {part.name}
          {part.amount === null ? null : (
            <span className="font-num"> · {money(part.amount)}</span>
          )}
        </Fact>
      ))}
      {model.sides.map((side) => (
        <Fact key={side.role} label={t(`transactionDetail.sides.${side.role}`)}>
          {side.name}
          {side.received === null ? null : (
            <span className="font-num"> · {money(side.received)}</span>
          )}
        </Fact>
      ))}
      {rate === null ? null : (
        <Fact label={t('transactionDetail.fields.rate')} figure>
          {rate}
        </Fact>
      )}
      {entry.funding === 'outside' ? (
        <Fact label={t('transactionDetail.fields.paidWith')}>
          {t('transactionDetail.outside')}
        </Fact>
      ) : null}
      {entry.postings.some((p) => p.spread === true) ? (
        <Fact label={t('transactionDetail.fields.daily')}>
          {t(
            entry.postings.some(
              (p) => p.systemRole === 'expenses' && p.spread !== true,
            )
              ? 'transactionDetail.spreadPart'
              : 'transactionDetail.spread',
          )}
        </Fact>
      ) : null}
      {entry.billShares?.map((share) => (
        <Fact
          key={`${share.billId}:${share.dueOn}`}
          label={t('transactionDetail.fields.bill')}
        >
          {t('billMatch.pays', {
            name: share.billName,
            date: formatDay(share.dueOn, locale),
          })}
          {' · '}
          <Amount amount={share.amount} />
        </Fact>
      ))}
      {entry.billName === null || entry.billShares !== undefined ? null : (
        <Fact label={t('transactionDetail.fields.bill')}>
          {entry.billDueOn === undefined
            ? entry.billName
            : t('billMatch.pays', {
                name: entry.billName,
                date: formatDay(entry.billDueOn, locale),
              })}
        </Fact>
      )}
      {entry.recurring === undefined ? null : (
        <Fact label={t('recurring.fact')}>
          {t(
            entry.recurring.auto
              ? 'recurring.factPosted'
              : 'recurring.factLogged',
            { date: formatDay(entry.recurring.dueOn, locale) },
          )}
        </Fact>
      )}
      {lines.map((line, index) => (
        <Fact
          key={index}
          label={index === 0 ? t('transactionDetail.budget.title') : ''}
        >
          {budgetText(line)}
        </Fact>
      ))}
      {coverLine(lines) === undefined ? null : (
        <Fact label={t('transactionDetail.cover.title')}>
          {coverText(lines)}
        </Fact>
      )}
      {entry.source === 'web' ? null : (
        // Typed in by hand is the ordinary case and goes without saying.
        <Fact label={t('transactionDetail.fields.source')} muted>
          {t(`transactionDetail.sources.${entry.source}`)}
        </Fact>
      )}
    </Facts>
  );
}

/** `⋮`: the entry's place in its day, for those who do not drag the row. */
function OrderMenu({ order }: { order: DayOrder }) {
  const item = (id: 'up' | 'down') => {
    const move = order[id];
    return (
      <MenuItem
        id={id}
        label={t(`transactionDetail.order.${id}`)}
        icon={id === 'up' ? IconArrowUpLine : IconArrowDownLine}
        disabled={move === null || order.busy || order.blocked}
        onAction={() => {
          if (move !== null) order.onMove(move);
        }}
      />
    );
  };
  return (
    <MenuButton
      variant="icon"
      icon={IconMore2Line}
      label={t('transactionDetail.order.group')}
    >
      <MenuSection
        {...(order.blocked
          ? { title: t('transactionDetail.order.blocked'), note: true }
          : {})}
      >
        {item('up')}
        {item('down')}
      </MenuSection>
    </MenuButton>
  );
}

/** `Cafe budget · $12.00 left after`: the server's figure for one line. */
function budgetText(line: CoverLine): string {
  // What people owe of a shared bill is lent, not spent from a budget.
  if (line.loan)
    return t('transactionDetail.budget.loan', {
      amount: formatMoney(line.amount, 'symbol', locale),
    });
  const name = line.budgetName ?? t('transactionDetail.budget.none');
  if (line.leftAfter === null) return name;
  return t('transactionDetail.budget.line', {
    name,
    left: t('transactionDetail.budget.leftAfter', {
      left: formatMoney(line.leftAfter, 'symbol', locale),
    }),
  });
}

/** Who paid past the budget, as the server split it. */
function coverText(lines: readonly CoverLine[]): string {
  const parts = lines.filter(isCovered).flatMap((line) => [
    ...coverParts(line).map((c) =>
      t('transactionDetail.cover.from', {
        name: c.name,
        amount: formatMoney(c.amount, 'symbol', locale),
      }),
    ),
    ...(line.uncovered.amountMinor === 0
      ? []
      : [
          t('transactionDetail.cover.uncovered', {
            amount: formatMoney(line.uncovered, 'symbol', locale),
          }),
        ]),
    ...(line.overridden ? [t('transactionDetail.cover.chosen')] : []),
  ]);
  return parts.join(' · ');
}

function CoverSheetLoader({
  entryId,
  line,
  onClose,
}: {
  entryId: string;
  line: CoverLine | undefined;
  onClose: () => void;
}) {
  const budgets = useQuery(budgetsQuery);
  if (line === undefined || budgets.data === undefined) return null;
  return (
    <CoverSheet
      entryId={entryId}
      line={line}
      order={budgets.data.coverOrder}
      onClose={onClose}
    />
  );
}

/**
 * The versions an edit left behind, newest first, each followed by the one it
 * replaced; and what became of this entry if it was deleted or replaced.
 */
function History({
  entry,
  onOpen,
  onChanged,
}: {
  entry: TransactionView;
  onOpen: (id: string) => void;
  onChanged: () => void;
}) {
  const hasHistory =
    entry.replacesId !== null ||
    entry.replacedById !== null ||
    entry.reversedById !== null ||
    entry.restoredById !== null;
  if (!hasHistory) return null;
  return (
    <section
      aria-label={t('transactionDetail.history.title')}
      className="-mx-pad flex flex-col"
    >
      <SectionHead title={t('transactionDetail.history.title')} />
      {entry.replacedById === null ? null : (
        <LinkRow
          label={t('transactionDetail.history.newer')}
          onPress={() => {
            onOpen(entry.replacedById ?? '');
          }}
        />
      )}
      {entry.reversedById === null ? null : (
        <LinkRow
          label={t('transactionDetail.history.deletedBy')}
          onPress={() => {
            onOpen(entry.reversedById ?? '');
          }}
        />
      )}
      {entry.restoredById === null ? null : (
        <LinkRow
          label={t('transactionDetail.history.restoredAs')}
          onPress={() => {
            onOpen(entry.restoredById ?? '');
          }}
        />
      )}
      {entry.replacesId === null ? null : (
        <Version
          id={entry.replacesId}
          n={1}
          current={entry.replacedById === null}
          onOpen={onOpen}
          onChanged={onChanged}
        />
      )}
    </section>
  );
}

function LinkRow({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Row
      columns={linkColumns}
      onPress={onPress}
      cells={[
        <span key="label" className="font-ui">
          {label}
        </span>,
        <IconArrowRightSLine
          key="go"
          aria-hidden="true"
          className="block size-4 text-text-muted"
        />,
      ]}
    />
  );
}

const linkColumns: readonly RowColumn[] = [
  { width: 'minmax(0, 1fr)' },
  { width: 'calc(var(--u) * 2)' },
];

const versionColumns: readonly RowColumn[] = [
  { width: 'minmax(0, 1fr)' },
  { width: 'auto' },
  { width: 'auto' },
];

/** One earlier version, and (below it) the one it replaced. */
function Version({
  id,
  n,
  current,
  onOpen,
  onChanged,
}: {
  id: string;
  n: number;
  /** The entry on screen is the newest version, so reverting is allowed. */
  current: boolean;
  onOpen: (id: string) => void;
  onChanged: () => void;
}) {
  const version = useQuery(entryQuery(id));
  const accounts = useQuery(allAccountsQuery);
  const categories = useQuery(allCategoriesQuery);
  const revert = useMutation({
    mutationFn: () => revertTransaction(id),
    onSuccess: (edited) => {
      postEntryNotices(edited.replacement.id, edited.notices);
      onChanged();
      onOpen(edited.replacement.id);
    },
  });
  if (
    version.data === undefined ||
    accounts.data === undefined ||
    categories.data === undefined
  )
    return null;
  const [row] = ledgerRows(
    [version.data],
    accounts.data.accounts,
    categories.data.categories,
  );
  return (
    <>
      <Row
        columns={versionColumns}
        cells={[
          <span key="when">
            {t('transactionDetail.history.version', { n })} ·{' '}
            {formatTerminalDay(version.data.occurredOn, locale)}
          </span>,
          row?.amount == null ? null : (
            <Amount
              key="amount"
              amount={row.amount}
              kind={row.moves ? 'transfer' : 'plain'}
              locale={locale}
            />
          ),
          current ? (
            <Button
              key="revert"
              isDisabled={revert.isPending}
              onPress={() => {
                revert.mutate();
              }}
            >
              {t('transactionDetail.history.revert')}
            </Button>
          ) : null,
        ]}
      />
      {version.data.replacesId === null ? null : (
        <Version
          id={version.data.replacesId}
          n={n + 1}
          current={current}
          onOpen={onOpen}
          onChanged={onChanged}
        />
      )}
    </>
  );
}

const SAME_PAYEE_SHOWN = 4;

// Other entries from the payee: the report's own match (`payee` with
// `type=expense` and `undone=hide`), newest first, no period.
function samePayeeQuery(payee: string) {
  return queryOptions({
    queryKey: ['transactions', 'payee', payee],
    queryFn: () =>
      call(endpoints.transactions, {
        query: {
          payee,
          type: 'expense',
          undone: 'hide',
          limit: SAME_PAYEE_SHOWN + 1,
        },
      }),
  });
}

const payeeColumns: readonly RowColumn[] = [
  { width: chars(7) },
  { width: 'minmax(0, 1fr)' },
  { width: amountTrack(9) },
];

/** What was spent there before, each with a bar against the largest. */
function SamePayee({
  payee,
  entry,
  amount,
  categories,
  onOpen,
}: {
  payee: string;
  entry: TransactionView;
  /** The open entry's own amount, which the bars compare with too. */
  amount: Money | null;
  categories: readonly CategoryView[];
  onOpen: (id: string) => void;
}) {
  const others = useQuery(samePayeeQuery(payee));
  const accounts = useQuery(allAccountsQuery);
  if (others.data === undefined || accounts.data === undefined) return null;
  const rows = ledgerRows(
    others.data.transactions.filter((e) => e.id !== entry.id),
    accounts.data.accounts,
    categories,
  ).slice(0, SAME_PAYEE_SHOWN);
  if (rows.length === 0)
    return (
      <p className="mt-2 text-text-muted">
        {t('transactionDetail.payee.empty')}
      </p>
    );
  const largest = largestOf(amount, rows);
  const title = t('transactionDetail.payee.title', { name: payee });
  return (
    <section aria-label={title} className="-mx-pad flex flex-col">
      <SectionHead title={title}>
        <ButtonLink
          to="/transactions"
          search={{ payee, type: 'expense', period: 'all' }}
          kind="bare"
        >
          {t('transactionDetail.payee.all')}
        </ButtonLink>
      </SectionHead>
      {rows.map((other) => (
        <Row
          key={other.id}
          columns={payeeColumns}
          onPress={() => {
            onOpen(other.id);
          }}
          cells={[
            <span key="day" className="text-text-muted">
              {formatTerminalDate(other.occurredOn, locale)}
            </span>,
            other.amount === null ||
            other.amount.currency !== amount?.currency ? null : (
              // The amount is written beside it, so the bar is not read out.
              <div key="bar" aria-hidden="true">
                <Bar
                  value={barFraction(
                    Math.abs(other.amount.amountMinor),
                    largest,
                  )}
                  label=""
                />
              </div>
            ),
            other.amount === null ? null : (
              <span key="amount" className="block text-right">
                <Amount amount={other.amount} locale={locale} />
              </span>
            ),
          ]}
        />
      ))}
    </section>
  );
}
