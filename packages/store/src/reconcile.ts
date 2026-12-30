import {
  accountId,
  balanceAdjustment,
  balanceFromOwed,
  defaultPolicies,
  reconciliation,
} from '@allotr/core';
import type { LocalDate, Money, ReconcileResultView } from '@allotr/shared';
import type { Kysely } from 'kysely';
import type { DB } from './schema.ts';
import { RequestProblem } from './domain-errors.ts';
import { findOwned } from './accounts.ts';
import {
  appendTransaction,
  ensureSystemAccounts,
  loadChart,
  loadLedger,
  newEntry,
  userToday,
} from './store.ts';
import { getTransaction } from './transactions.ts';
import { newId } from './ids.ts';

// Reconciling an account against the bank (FR-L9). A match is recorded.
// What happens to a difference is the reconcile policy's call; the default
// reports it until the user asks for the one-tap balance adjustment, which
// is recorded with it.

export type Reconcile = Readonly<{
  /** Exactly one of `balance` and `amountOwed` (the request schema). */
  balance?: Money | undefined;
  /** A debt's statement amount, positive for money owed. */
  amountOwed?: Money | undefined;
  on?: LocalDate | undefined;
  adjust?: boolean | undefined;
  /**
   * The difference the user saw; an adjustment is refused if it moved,
   * unless it moved to zero.
   */
  expectedDifference?: Money | undefined;
}>;

// A statement's amount owed is the negative balance (docs/domain.md).
function statedBalance(input: Reconcile): Money {
  if (input.balance !== undefined) return input.balance;
  if (input.amountOwed !== undefined) return balanceFromOwed(input.amountOwed);
  throw new RequestProblem(
    400,
    'balance_required',
    'Give the balance or the amount owed.',
    [{ path: '/balance', message: 'Required' }],
  );
}

function stale(): RequestProblem {
  return new RequestProblem(
    409,
    'reconcile_stale',
    'The ledger changed since the check. Check the balance again.',
  );
}

/**
 * Compares the bank's balance with the ledger's at the end of `on` and
 * records a match. With `adjust`, a difference is posted as a balance
 * adjustment dated `on`, then recorded, in one database transaction.
 */
export async function reconcileAccount(
  db: Kysely<DB>,
  userId: string,
  id: string,
  input: Reconcile,
  now: Date,
): Promise<ReconcileResultView> {
  const result = await db.transaction().execute(async (trx) => {
    const account = await findOwned(trx, userId, id);
    if (account.archived === 1) {
      throw new RequestProblem(
        409,
        'account_archived',
        'This account is archived.',
      );
    }
    const { expectedDifference } = input;
    for (const [path, amount] of [
      ['/balance', input.balance],
      ['/amountOwed', input.amountOwed],
      ['/expectedDifference', expectedDifference],
    ] as const) {
      if (amount !== undefined && amount.currency !== account.currency) {
        throw new RequestProblem(
          400,
          'currency_mismatch',
          `Give the amounts in ${account.currency}.`,
          [{ path, message: `Expected ${account.currency}` }],
        );
      }
    }
    const today = await userToday(trx, userId, now);
    const on = input.on ?? today;
    if (on > today) {
      throw new RequestProblem(
        400,
        'future_date',
        'Reconcile against a balance from today or earlier.',
        [{ path: '/on', message: 'After today' }],
      );
    }
    const balance = statedBalance(input);
    let chart = await loadChart(trx, userId);
    const ledger = await loadLedger(trx, userId, chart);
    const check = reconciliation(chart, ledger, {
      accountId: accountId(id),
      stated: balance,
      on,
    });
    const matched = check.difference.amountMinor === 0;
    const requested = input.adjust === true;
    // A difference that dropped to zero since the user saw it (the missing
    // entry was logged meanwhile) is a match, not a conflict.
    if (
      requested &&
      !matched &&
      expectedDifference !== undefined &&
      expectedDifference.amountMinor !== check.difference.amountMinor
    ) {
      throw stale();
    }
    if (
      !matched &&
      defaultPolicies.reconcile.onDifference(requested) === 'report'
    ) {
      return { on, check, reconciled: false, adjustmentId: null };
    }

    let adjustmentId: string | null = null;
    if (!matched) {
      chart = await ensureSystemAccounts(
        trx,
        userId,
        chart,
        [balance.currency],
        now,
      );
      const entry = balanceAdjustment(chart, newEntry(now, on), {
        accountId: accountId(id),
        difference: check.difference,
      });
      await appendTransaction(trx, userId, entry, { source: 'api' });
      adjustmentId = entry.id;
    }
    await trx
      .insertInto('reconciliations')
      .values({
        id: newId(),
        user_id: userId,
        account_id: id,
        currency: balance.currency,
        on_date: on,
        stated_minor: balance.amountMinor,
        computed_minor: check.ledger.amountMinor,
        adjustment_transaction_id: adjustmentId,
        created_at: now.toISOString(),
      })
      .execute();
    return { on, check, reconciled: true, adjustmentId };
  });

  return {
    on: result.on,
    stated: result.check.stated,
    ledgerBalance: result.check.ledger,
    difference: result.check.difference,
    reconciled: result.reconciled,
    adjustment:
      result.adjustmentId === null
        ? null
        : await getTransaction(db, userId, result.adjustmentId),
  };
}
