import { chars } from '@/components/row-columns';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type {
  TransactionView,
  WithdrawalLinkCandidateView,
  WithdrawalLinkView,
} from '@allotr/shared';
import { Amount } from '@/components/amount';
import { Button, Tag } from '@/components/buttons';
import { SectionHead } from '@/components/facts';
import { Row } from '@/components/row';
import type { RowColumn } from '@/components/row-columns';
import { ledgerRows } from '@/features/ledger/rows';
import { formatTerminalDate } from '@/features/today/format';
import { IconCloseLine } from '@/generated/icons';
import {
  allAccountsQuery,
  allCategoriesQuery,
  entryQuery,
  entryQueryKeys,
} from '@/lib/ledger';
import { describeProblem } from '@/lib/problem';
import {
  deleteWithdrawalLink,
  linkCandidatesQuery,
} from '@/lib/withdrawal-links';
import { cn } from '@/lib/utils';
import { t } from '@/messages/t';
import { WithdrawalLinkSheet } from './withdrawal-link-sheet.tsx';
import {
  candidateTitle,
  canTakeLinks,
  otherEntryId,
  sectionRole,
  type LinkRole,
} from './withdrawal-link-model.ts';

const locale = 'en';

const columns: readonly RowColumn[] = [
  { width: chars(7) },
  { width: 'minmax(0, 1fr)' },
  { width: 'auto' },
  { width: 'auto' },
];

export interface EntryLinks {
  role: LinkRole;
  /** Opens the sheet that adds a link; null when nothing fits the entry. */
  add: (() => void) | null;
  failed: boolean;
  /** The sheet, while it is open. */
  adding: boolean;
  options: readonly WithdrawalLinkCandidateView[];
  close: () => void;
}

/**
 * What an entry can be linked with (ADR 0038): the server says which entries
 * fit, and the detail offers the action only when there are some.
 */
export function useWithdrawalLinks(entry: TransactionView): EntryLinks {
  const [adding, setAdding] = useState(false);
  const live = canTakeLinks(entry);
  const candidates = useQuery(linkCandidatesQuery(entry.id, live));
  const options = live ? (candidates.data?.candidates ?? []) : [];
  return {
    role: sectionRole(entry, live ? candidates.data?.role : undefined),
    add:
      options.length === 0
        ? null
        : () => {
            setAdding(true);
          },
    failed: live && candidates.isError,
    adding: adding && options.length > 0,
    options,
    close: () => {
      setAdding(false);
    },
  };
}

/**
 * "Paid from savings" on an expense and "paid for" on a savings withdrawal
 * (ADR 0038): the links the entry has, each removable, and the sheet that
 * adds one.
 */
export function WithdrawalLinksSection({
  entry,
  links,
  onOpen,
}: {
  entry: TransactionView;
  links: EntryLinks;
  onOpen: (id: string) => void;
}) {
  const { role, options, failed, adding, close } = links;
  const list = entry.withdrawalLinks;
  const title = t(`withdrawalLinks.${role}.title`);
  return (
    <>
      {list.length === 0 && !failed ? null : (
        <section aria-label={title} className="-mx-pad flex flex-col">
          <SectionHead title={title} />
          {list.map((link) => (
            <LinkLine
              key={link.id}
              link={link}
              entryId={entry.id}
              onOpen={onOpen}
            />
          ))}
          {failed ? (
            <p role="alert" className="px-pad text-text-muted">
              {t('withdrawalLinks.loadFailed')}
            </p>
          ) : null}
        </section>
      )}
      {adding ? (
        <WithdrawalLinkSheet
          entry={entry}
          role={role}
          candidates={options}
          onClose={close}
        />
      ) : null}
    </>
  );
}

/** One link: the entry at the other end, the amount, and remove. */
function LinkLine({
  link,
  entryId,
  onOpen,
}: {
  link: WithdrawalLinkView;
  entryId: string;
  onOpen: (id: string) => void;
}) {
  const queryClient = useQueryClient();
  const otherId = otherEntryId(link, entryId);
  const other = useQuery(entryQuery(otherId));
  const accounts = useQuery(allAccountsQuery);
  const categories = useQuery(allCategoriesQuery);
  const [confirming, setConfirming] = useState(false);
  const remove = useMutation({
    mutationFn: () => deleteWithdrawalLink(link.id),
    onSuccess: () => {
      for (const queryKey of entryQueryKeys)
        void queryClient.invalidateQueries({ queryKey });
    },
  });

  const [row] =
    other.data === undefined ||
    accounts.data === undefined ||
    categories.data === undefined
      ? []
      : ledgerRows(
          [other.data],
          accounts.data.accounts,
          categories.data.categories,
        );
  const name =
    row === undefined
      ? t('withdrawalLinks.loading')
      : candidateTitle(row, t('withdrawalLinks.noName'));
  const muted = !link.valid;
  return (
    <>
      <Row
        columns={columns}
        onRowClick={() => {
          onOpen(otherId);
        }}
        cells={[
          <span key="day" className="text-text-muted">
            {row === undefined
              ? ''
              : formatTerminalDate(row.occurredOn, locale)}
          </span>,
          <button
            key="name"
            type="button"
            title={name}
            aria-label={`${t('withdrawalLinks.open')} ${name}`}
            onClick={() => {
              onOpen(otherId);
            }}
            className={cn(
              'block min-h-6 w-full truncate font-ui',
              muted && 'text-text-muted',
            )}
          >
            {name}
          </button>,
          <Amount
            key="amount"
            amount={link.amount}
            locale={locale}
            className={cn(muted && 'text-text-muted line-through')}
          />,
          <Button
            key="remove"
            kind="bare"
            icon={IconCloseLine}
            aria-label={t('withdrawalLinks.removeLabel', { name })}
            aria-expanded={confirming}
            isDisabled={remove.isPending}
            className="-mr-1 text-text-muted hover:text-text"
            onPress={() => {
              setConfirming(!confirming);
            }}
          />,
        ]}
      />
      {link.reason === null ? null : (
        <p className="px-pad pb-1 text-text-muted">
          <Tag tone="warning">{t('withdrawalLinks.notCounting')}</Tag>{' '}
          {t(`withdrawalLinks.reasons.${link.reason}`)}
        </p>
      )}
      {confirming ? (
        <div
          role="group"
          aria-label={t('withdrawalLinks.confirm')}
          className="flex flex-wrap items-center gap-1 bg-raised px-pad py-2"
        >
          <p className="mb-1 w-full font-ui">{t('withdrawalLinks.confirm')}</p>
          <Button
            kind="danger"
            isDisabled={remove.isPending}
            onPress={() => {
              remove.mutate();
            }}
          >
            {remove.isPending
              ? t('withdrawalLinks.removing')
              : t('withdrawalLinks.confirmYes')}
          </Button>
          <Button
            onPress={() => {
              setConfirming(false);
            }}
          >
            {t('withdrawalLinks.confirmKeep')}
          </Button>
        </div>
      ) : null}
      {remove.isError ? (
        <p role="alert" className="px-pad py-1 text-negative">
          {describeProblem(remove.error).message}
        </p>
      ) : null}
    </>
  );
}
