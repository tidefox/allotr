import { spellingKey, type PayeeView } from '@allotr/shared';

// Payees as the forms use them (ADR 0044): which one a typed name means,
// which to offer, and the category it brings.

/** The payee a typed name means, spelled any way. */
export function payeeNamed(
  payees: readonly PayeeView[],
  name: string,
): PayeeView | undefined {
  const key = spellingKey(name);
  return key === null
    ? undefined
    : payees.find((payee) => spellingKey(payee.name) === key);
}

/**
 * The payees to offer under what is typed: those whose name, or a word of
 * it, starts that way. Archived ones are not offered, and nothing is once
 * the name is complete.
 */
export function payeeSuggestions(
  payees: readonly PayeeView[],
  typed: string,
  limit: number,
): PayeeView[] {
  if (payeeNamed(payees, typed) !== undefined) return [];
  const query = spellingKey(typed) ?? '';
  return payees
    .filter((payee) => {
      const key = spellingKey(payee.name) ?? '';
      return (
        !payee.archived && (key.startsWith(query) || key.includes(` ${query}`))
      );
    })
    .slice(0, limit);
}

/**
 * The category a payee brings to a new entry: its default for the kind,
 * else the last one used with it. Only one that can still be chosen.
 */
export function payeeCategory(
  payee: PayeeView | undefined,
  kind: 'expense' | 'income',
  usable: ReadonlySet<string>,
): string | undefined {
  if (payee === undefined) return undefined;
  const choices =
    kind === 'expense'
      ? [payee.expenseCategoryId, payee.lastExpenseCategoryId]
      : [payee.incomeCategoryId, payee.lastIncomeCategoryId];
  return choices.find((id): id is string => id !== null && usable.has(id));
}
