import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { LocalDate } from '@allotr/shared';
import { entryQueryKeys } from '@/lib/ledger';
import {
  billQueryKeys,
  dismissBillMatch,
  payBill,
  unpayBill,
} from '@/lib/settings';
import { dismissNote, getCommandState } from '@/shell/command/store.ts';

export type BillLinkAction = Readonly<{
  kind: 'link' | 'part' | 'decline' | 'unlink';
  billId: string;
  dueOn: LocalDate;
  entryId: string;
}>;

/** Links an entry to a due date, turns the suggestion down, or unlinks. */
export function useBillLink() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ kind, billId, dueOn, entryId }: BillLinkAction) => {
      if (kind === 'link')
        await payBill(billId, { dueOn, transactionId: entryId });
      else if (kind === 'part')
        await payBill(billId, { dueOn, transactionId: entryId, part: true });
      else if (kind === 'unlink') await unpayBill(billId, dueOn, true, entryId);
      else await dismissBillMatch(billId, { dueOn, transactionId: entryId });
    },
    onSuccess: async (_, { entryId }) => {
      // The reply line may still be asking about this entry.
      if (getCommandState().note?.about === entryId) dismissNote();
      await Promise.all(
        [...billQueryKeys, ...entryQueryKeys].map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      );
    },
  });
}
