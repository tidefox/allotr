import { t } from '@/messages/t';
import {
  money,
  type AccountView,
  type BudgetView,
  type CategoryView,
  type LocalDate,
  type Money,
  type TransactionView,
} from '@allotr/shared';

// The spending a budget counted, for its detail. The list is for reading;
// the figures above it are the server's.

export type BudgetEntry = Readonly<{
  id: string;
  occurredOn: LocalDate;
  note: string | null;
  /** The payee, else the category, for an entry without a note. */
  fallback: string | null;
  /** What it took, as money going out; null when the entry needs opening. */
  amount: Money | null;
}>;

/**
 * The entries of the budget's category that count toward it: from an
 * on-budget account, not a bill, and not in another budget's category (a
 * sub-budget counts its own). Of a split entry only the budget's line counts.
 */
export function budgetEntries(
  budget: BudgetView,
  budgets: readonly BudgetView[],
  entries: readonly TransactionView[],
  accounts: readonly AccountView[],
  categories: readonly CategoryView[],
): BudgetEntry[] {
  const { target } = budget;
  const inBudget = (id: string) =>
    target.kind !== 'category' ||
    target.categoryId === id ||
    categories.some((c) => c.id === id && c.parentId === target.categoryId);
  const onBudget = new Set(
    accounts.filter((a) => a.budgetGroup === 'on').map((a) => a.id),
  );
  const others = new Set(
    budgets.flatMap((b) =>
      b.id !== budget.id && b.target.kind === 'category'
        ? [b.target.categoryId]
        : [],
    ),
  );
  return entries.flatMap((entry): BudgetEntry[] => {
    if (entry.billId !== null || entry.funding === 'outside') return [];
    const own = entry.postings.filter((p) => p.systemRole === null);
    if (!own.some((p) => onBudget.has(p.accountId))) return [];
    const spent = entry.postings.filter((p) => p.systemRole === 'expenses');
    const lines = spent.filter((p) => {
      const id = p.categoryId ?? entry.categoryId ?? '';
      return !others.has(id) && (spent.length === 1 || inBudget(id));
    });
    if (lines.length === 0) return [];
    const [first, second] = lines;
    const categoryId = first?.categoryId ?? entry.categoryId;
    return [
      {
        id: entry.id,
        occurredOn: entry.occurredOn,
        note:
          entry.note ??
          (entry.refundOf === undefined ? null : t('refunds.title')),
        fallback:
          entry.payee?.name ??
          categories.find((c) => c.id === categoryId)?.name ??
          null,
        amount:
          first === undefined || second !== undefined
            ? null
            : money(-first.amount.amountMinor, first.amount.currency),
      },
    ];
  });
}
