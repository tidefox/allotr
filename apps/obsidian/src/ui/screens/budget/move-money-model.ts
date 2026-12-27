import type { AccountView } from '@allotr/shared';

// Which accounts a move offers, and in which order; the first of each side is
// what the form starts with.

/** `into` a goal's accounts, or `outOf` a pool's. */
export type MoveEnds =
  | Readonly<{ into: readonly string[] }>
  | Readonly<{ outOf: readonly string[] }>;

const usable = (accounts: readonly AccountView[]) =>
  accounts.filter((a) => !a.archived && a.kind !== 'liability');

/**
 * Money goes into one of the goal's accounts from any other, an on-budget one
 * in the same currency first; or out of one of the pool's accounts to any
 * account, another pool's first. Credit is not offered: it holds no money.
 */
export function moveAccounts(
  accounts: readonly AccountView[],
  ends: MoveEnds,
): Readonly<{ from: readonly AccountView[]; to: readonly AccountView[] }> {
  const open = usable(accounts);
  const by = (rank: (a: AccountView) => number) => (list: AccountView[]) =>
    list.sort((a, b) => rank(a) - rank(b));
  if ('into' in ends) {
    const to = open.filter((a) => ends.into.includes(a.id));
    const currency = to[0]?.currency;
    const from = by(
      (a) =>
        (a.currency === currency ? 0 : 2) + (a.budgetGroup === 'on' ? 0 : 1),
    )(open.filter((a) => to.length > 1 || a.id !== to[0]?.id));
    return { from, to };
  }
  // In the pool's own order, the largest account first.
  const from = ends.outOf.flatMap((id) => open.filter((a) => a.id === id));
  const currency = from[0]?.currency;
  const to = by(
    (a) =>
      (ends.outOf.includes(a.id) ? 2 : 0) + (a.currency === currency ? 0 : 1),
  )(open.filter((a) => from.length > 1 || a.id !== from[0]?.id));
  return { from, to };
}
