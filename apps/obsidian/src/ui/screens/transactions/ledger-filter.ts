import type { LocalDate } from '@allotr/shared';
import type { LedgerFilter } from '@/lib/ledger';
import {
  periodEntries,
  periodRange,
  type CycleBounds,
  type DateRange,
} from './period.ts';
import type { TransactionsView } from './search-params.ts';

// The list query of a view. The screen and its preload both ask this, so that
// they ask for the same list.

export function ledgerFilterOf(
  view: TransactionsView,
  today: LocalDate | undefined,
  cycles: readonly CycleBounds[] | undefined,
): Readonly<{
  /** `undefined` while loading, `null` for a period with no dates. */
  range: DateRange | null | undefined;
  filter: LedgerFilter;
}> {
  const range =
    today === undefined || cycles === undefined
      ? undefined
      : periodRange(view.period, today, cycles);
  return {
    range,
    filter: {
      ...range,
      ...(cycles === undefined ? {} : periodEntries(view.period, cycles)),
      q: view.q,
      payee: view.payee,
      type: view.type,
      group: view.group,
      sort: view.sort,
      accountId:
        view.accounts.length === 0 ? undefined : view.accounts.join(','),
      categoryId:
        view.categories.length === 0 ? undefined : view.categories.join(','),
      undone: view.deleted ? 'show' : 'hide',
    },
  };
}
