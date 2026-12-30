import type { CreateTransactionBody } from '@allotr/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { postEntryNotices } from '@/lib/entry-notices';
import { editTransaction, entryQueryKeys } from '@/lib/ledger';

/**
 * Replaces an entry: a reversal plus the new entry. Resolves to the ID of the
 * entry the body became. New entries are logged by the log panel.
 */
export function useSaveEntry(editId: string) {
  const queryClient = useQueryClient();
  const refresh = () => {
    for (const queryKey of entryQueryKeys)
      void queryClient.invalidateQueries({ queryKey });
  };
  return useMutation({
    mutationFn: async (entry: {
      body: CreateTransactionBody;
      /** Still sent by the edit sheet; an edit takes none. */
      idempotencyKey?: string;
    }) => {
      const edited = await editTransaction(editId, entry.body);
      postEntryNotices(edited.replacement.id, edited.notices);
      return edited.replacement.id;
    },
    // Not awaited: the dialog closes at once and the views refetch behind it.
    onSuccess: refresh,
    // A refused edit usually means the entry changed elsewhere (undone in
    // another tab): show what it is now.
    onError: refresh,
  });
}
