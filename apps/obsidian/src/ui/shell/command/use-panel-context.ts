import {
  type LocalDate,
  type PayeeView,
  type TransactionView,
} from '@allotr/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { type EntryKind } from '@/features/quick-entry/draft';
import { deviceStorage, readLastUsed } from '@/features/quick-entry/last-used';
import { type PanelContext } from '@/features/quick-entry/panel';
import { recentNotes } from '@/features/quick-entry/recents';
import {
  accountsQuery,
  categoriesQuery,
  ledgerSettingsQuery,
  payeesQuery,
  todayQuery,
} from '@/lib/ledger';
import { recentEntriesQuery } from './recent-entries.ts';
import { useCommandState } from './store.ts';

// What the log panel and its suggestions are worked out from.

const locale = 'en';
const NO_PAYEES: readonly PayeeView[] = [];

function clock(timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date());
}

/** What the panel knows about the ledger; null until it is loaded. */
export function usePanelContext(
  kind: EntryKind,
  note: string,
):
  | (PanelContext & {
      readonly today: LocalDate;
      /** The latest entries of the kind, newest first. */
      readonly entries: readonly TransactionView[];
    })
  | null {
  const { intoAccountId } = useCommandState();
  const accounts = useQuery(accountsQuery).data?.accounts;
  const categories = useQuery(categoriesQuery).data?.categories;
  const today = useQuery(todayQuery).data?.today;
  const settings = useQuery(ledgerSettingsQuery).data;
  // Not waited for: the panel takes typing before the payees are read.
  const payees = useQuery(payeesQuery).data?.payees ?? NO_PAYEES;
  const recent = useQuery(recentEntriesQuery(kind)).data?.transactions;
  // Older notes than the recent entries hold: ask for what is typed.
  const words = note.trim();
  const [asked, setAsked] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => {
      setAsked(words.length < 2 ? '' : words);
    }, 120);
    return () => {
      clearTimeout(timer);
    };
  }, [words]);
  const found = useQuery({
    ...recentEntriesQuery(kind, asked),
    enabled: asked !== '',
    placeholderData: keepPreviousData,
  }).data?.transactions;
  const lastUsed = useMemo(() => readLastUsed(deviceStorage()), []);
  return useMemo(() => {
    if (
      accounts === undefined ||
      categories === undefined ||
      today === undefined
    )
      return null;
    const entries: TransactionView[] = [
      ...(recent ?? []),
      ...(asked === '' ? [] : (found ?? [])),
    ];
    return {
      accounts,
      categories,
      today,
      lastUsed,
      payees,
      entries: recent ?? [],
      recents: recentNotes(entries, kind, accounts, categories),
      now:
        settings?.entryTimes === 'prefill-now'
          ? clock(settings.timeZone)
          : null,
      intoAccountId,
      locale,
    };
  }, [
    accounts,
    categories,
    today,
    recent,
    asked,
    found,
    lastUsed,
    kind,
    settings,
    intoAccountId,
    payees,
  ]);
}
