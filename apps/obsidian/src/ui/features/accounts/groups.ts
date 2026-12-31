import type { AccountView } from '@allotr/shared';

// Which accounts the account forms offer. Balances come from the server;
// nothing here adds money up.

/** Where a balance can be moved before archiving: open, same currency. */
export function transferTargets(
  account: AccountView,
  accounts: readonly AccountView[],
): AccountView[] {
  return accounts.filter(
    (a) =>
      a.id !== account.id && !a.archived && a.currency === account.currency,
  );
}
