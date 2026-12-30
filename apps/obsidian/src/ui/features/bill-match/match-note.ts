import type { BillMatchView } from '@allotr/shared';
import { formatDay } from '@/features/today/format';
import { errorMessage } from '@/lib/problem';
import { dismissBillMatch, payBill } from '@/lib/settings';
import { t } from '@/messages/t';
import { say, type CommandNote } from '@/shell/command/store.ts';

const locale = 'en';

/**
 * The question on the reply line after logging. Nothing is linked until the
 * user says so; `changed` reads the figures again.
 */
export function matchNote(
  match: BillMatchView,
  changed: () => void,
): CommandNote {
  const named = {
    name: match.billName,
    date: formatDay(match.dueOn, locale),
  };
  const report = (key: 'billMatch.failed' | 'billMatch.declineFailed') => {
    return (failure: unknown) => {
      say({
        text: t(key, { name: match.billName, reason: errorMessage(failure) }),
      });
    };
  };
  return {
    text: t('billMatch.ask', named),
    about: match.entry.id,
    action: {
      label: t('billMatch.accept'),
      run: () => {
        payBill(match.billId, {
          dueOn: match.dueOn,
          transactionId: match.entry.id,
        }).then(() => {
          changed();
          say({ text: t('billMatch.done', named) });
        }, report('billMatch.failed'));
      },
    },
    decline: {
      label: t('billMatch.decline'),
      run: () => {
        dismissBillMatch(match.billId, {
          dueOn: match.dueOn,
          transactionId: match.entry.id,
        }).then(changed, report('billMatch.declineFailed'));
      },
    },
  };
}
