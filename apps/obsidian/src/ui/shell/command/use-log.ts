import {
  type AccountView,
  type CategoryView,
  type Money,
  type TransactionView,
} from '@allotr/shared';
import { useQueryClient, type QueryKey } from '@tanstack/react-query';
import { useCallback, useRef, useState } from 'react';
import type { PanelBody } from '@/features/quick-entry/panel';
import { markFresh } from '@/lib/fresh-entry';
import { haptic } from '@/lib/haptics';
import { createIou, iouQueryKeys } from '@/lib/ious';
import {
  accountsQuery,
  allCategoriesQuery,
  createTransaction,
  entryQueryKeys,
  reverseTransaction,
} from '@/lib/ledger';
import { errorMessage } from '@/lib/problem';
import { randomId } from '@/lib/random-id';
import {
  billMatchesQuery,
  billQueryKeys,
  createBill,
  deleteBill,
  payBill,
} from '@/lib/settings';
import { matchNote } from '@/features/bill-match/match-note';
import { t } from '@/messages/t';
import { loggedFromTransaction } from './logged.ts';
import {
  dismissLogged,
  forgetLogged,
  getCommandState,
  say,
  showLogged,
  type LoggedEntry,
} from './store.ts';

// Saving an entry from the log panel or the command line, and undoing it.

export interface LogRequest {
  readonly body: PanelBody;
  /** Set to make a monthly bill of the entry as well. */
  readonly monthly?: boolean;
  /** Told why the entry was not saved, also when the form is gone by then. */
  readonly onError?: (reason: string) => void;
}

/**
 * The idempotency key of each entry not yet known to be saved, by its body:
 * a retry keeps it, also from a form opened again for it.
 */
const unsaved = new Map<string, string>();

function useRefresh() {
  const queryClient = useQueryClient();
  return useCallback(
    (keys: readonly QueryKey[]) => {
      for (const queryKey of keys)
        void queryClient.invalidateQueries({ queryKey });
    },
    [queryClient],
  );
}

/** The day of the month in YYYY-MM-DD. */
const dayOf = (date: string) => Number(date.slice(8, 10));

/**
 * `log` saves one entry and shows it on the reply line. It resolves to true
 * when the entry is in the ledger. A second call while one runs does nothing,
 * and a retry of the same entry keeps its idempotency key, so neither a
 * double Enter nor a lost answer logs twice.
 */
export function useLogEntry() {
  const queryClient = useQueryClient();
  const refresh = useRefresh();
  const running = useRef(false);
  const [isPending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const show = useCallback(
    async (created: TransactionView, billId?: string) => {
      const [accounts, categories] = await Promise.all([
        queryClient.query({ ...accountsQuery, staleTime: 'static' }),
        queryClient.query({ ...allCategoriesQuery, staleTime: 'static' }),
      ]);
      const logged = loggedFromTransaction(
        created,
        accounts.accounts satisfies readonly AccountView[],
        categories.categories satisfies readonly CategoryView[],
      );
      if (logged !== null)
        showLogged(billId === undefined ? logged : { ...logged, billId });
    },
    [queryClient],
  );

  // Asked after the entry is in and shown, so logging waits for nothing.
  // With no suggestion, or none by the time another entry is in, nothing is
  // said.
  const suggest = useCallback(
    async (created: TransactionView) => {
      try {
        const { matches } = await queryClient.query({
          ...billMatchesQuery,
          staleTime: 0,
        });
        const match = matches.find((m) => m.entry.id === created.id);
        if (match === undefined) return;
        if (getCommandState().lastLogged?.id !== created.id) return;
        say(
          matchNote(match, () => {
            refresh([...billQueryKeys, ...entryQueryKeys]);
          }),
        );
      } catch {
        // The entry is logged; the bills tab offers the suggestion again.
      }
    },
    [queryClient, refresh],
  );

  // The API has no single request for "an entry that repeats". The entry is
  // the fact, so it is saved first; the bill is made after it and marked paid
  // by it. When that fails the entry stays, and the user is told and can go on
  // from the step that failed.
  const makeBill = useCallback(
    (
      created: TransactionView,
      bill: Parameters<typeof createBill>[0],
    ): Promise<void> => {
      let billId: string | undefined;
      const attempt = async (): Promise<void> => {
        try {
          billId ??= (await createBill(bill)).id;
          await payBill(billId, {
            dueOn: created.occurredOn,
            transactionId: created.id,
          });
          refresh([...billQueryKeys, ...entryQueryKeys]);
          await show(created, billId);
          say({
            text: t('shell.log.monthly.made', {
              name: bill.name,
              day: dayOf(created.occurredOn),
            }),
          });
        } catch (failure) {
          refresh([...billQueryKeys, ...entryQueryKeys]);
          if (billId !== undefined) await show(created, billId);
          say({
            text: t(
              billId === undefined
                ? 'shell.log.monthly.notMade'
                : 'shell.log.monthly.notPaid',
              { name: bill.name, reason: errorMessage(failure) },
            ),
            action: {
              label: t('shell.log.monthly.retry'),
              run: () => void attempt(),
            },
          });
        }
      };
      return attempt();
    },
    [refresh, show],
  );

  const log = useCallback(
    async ({
      body,
      monthly = false,
      onError,
    }: LogRequest): Promise<boolean> => {
      if (running.current) return false;
      running.current = true;
      setPending(true);
      setError(null);
      const fingerprint = JSON.stringify(body);
      const idempotencyKey = unsaved.get(fingerprint) ?? randomId();
      unsaved.set(fingerprint, idempotencyKey);
      try {
        const created =
          body.type === 'iou'
            ? (await createIou(body.body, idempotencyKey)).transaction
            : await createTransaction(body.body, idempotencyKey);
        unsaved.delete(fingerprint);
        haptic('save');
        dismissLogged();
        await show(created);
        markFresh(created.id);
        refresh([...entryQueryKeys, ...iouQueryKeys]);
        const entry = body.body;
        if (!monthly && created.kind === 'expense') void suggest(created);
        if (monthly && 'kind' in entry && entry.kind === 'expense')
          await makeBill(created, {
            name: entry.note ?? '',
            accountId: entry.accountId,
            amount: entry.amount,
            dueDay: dayOf(created.occurredOn),
            ...(entry.categoryId === undefined
              ? {}
              : { categoryId: entry.categoryId }),
            ...(entry.foreignAmount === undefined
              ? {}
              : { price: entry.foreignAmount satisfies Money }),
          });
        return true;
      } catch (failure) {
        haptic('error');
        setError(errorMessage(failure));
        onError?.(errorMessage(failure));
        return false;
      } finally {
        running.current = false;
        setPending(false);
      }
    },
    [makeBill, refresh, show, suggest],
  );

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  return { log, isPending, error, clearError };
}

/** Undoes the entry logged last, and the bill that was made with it. */
export function useUndoLogged() {
  const refresh = useRefresh();
  const running = useRef(false);
  return useCallback(
    async (entry: LoggedEntry | null = getCommandState().lastLogged) => {
      if (entry === null || running.current) return;
      running.current = true;
      try {
        await reverseTransaction(entry.id);
        forgetLogged();
        say({ text: t('shell.command.undone') });
      } catch (failure) {
        say({
          text: t('shell.command.undoFailed', {
            reason: errorMessage(failure),
          }),
        });
        return;
      } finally {
        running.current = false;
        refresh([...entryQueryKeys, ...iouQueryKeys]);
      }
      if (entry.billId === undefined) return;
      try {
        await deleteBill(entry.billId);
      } catch (failure) {
        say({
          text: t('shell.log.monthly.kept', { reason: errorMessage(failure) }),
        });
      } finally {
        refresh(billQueryKeys);
      }
    },
    [refresh],
  );
}
