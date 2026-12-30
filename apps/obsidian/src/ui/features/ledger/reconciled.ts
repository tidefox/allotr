import type { AccountView, TransactionView } from '@allotr/shared';
import type { QuickEntryDraft } from '@/features/quick-entry/draft';

// Which accounts a change would put off the balance they were last
// reconciled to. It only compares what an entry says before and after, so no
// balance is worked out here; the notice is advice and never stops a save.

/** One account's side of an entry: how much, which way, and on what day. */
export interface Side {
  readonly accountId: string;
  readonly on: string;
  /** Signed text, only ever compared. */
  readonly amount: string;
}

const isDate = (text: string) => /^\d{4}-\d{2}-\d{2}$/.test(text);

/** The sides an entry has as the form shows it. */
export function sidesOfDraft(draft: QuickEntryDraft): Side[] {
  const on = draft.occurredOn;
  const amount = draft.amount.trim();
  const received = draft.received.trim();
  if (draft.kind === 'transfer') {
    return [
      { accountId: draft.accountId, on, amount: `-${amount}` },
      {
        accountId: draft.toAccountId,
        on,
        amount: `+${received === '' ? amount : received}`,
      },
    ];
  }
  const sign = draft.kind === 'expense' ? '-' : '+';
  return [{ accountId: draft.accountId, on, amount: `${sign}${amount}` }];
}

/** The sides a recorded entry has, for one that is deleted. */
export function sidesOfEntry(entry: TransactionView): Side[] {
  return entry.postings
    .filter((p) => p.systemRole === null)
    .map((p) => ({
      accountId: p.accountId,
      on: entry.occurredOn,
      amount: String(p.amount.amountMinor),
    }));
}

/**
 * The accounts whose balance on their last reconciled day changes when
 * `before` becomes `after` (nothing, for a delete). A date that is still
 * being typed says nothing yet.
 */
export function unsettledBy(
  accounts: readonly AccountView[],
  before: readonly Side[],
  after: readonly Side[],
): AccountView[] {
  if (after.some((side) => !isDate(side.on))) return [];
  return accounts.filter((account) => {
    const last = account.lastReconciledOn;
    if (last === null) return false;
    const counted = (sides: readonly Side[]) =>
      sides
        .filter((side) => side.accountId === account.id && side.on <= last)
        .map((side) => side.amount)
        .sort()
        .join('|');
    return counted(before) !== counted(after);
  });
}

/**
 * The same for an entry not saved yet, with the sides it will have. One dated
 * today says nothing: it is money moving now, and after reconciling in the
 * morning every log would otherwise carry the notice. An earlier day on or
 * before the last reconciled one is what gets said.
 */
export function unsettledByNew(
  accounts: readonly AccountView[],
  after: readonly Side[],
  today: string,
): AccountView[] {
  return unsettledBy(
    accounts,
    [],
    after.filter((side) => side.on !== today),
  );
}
