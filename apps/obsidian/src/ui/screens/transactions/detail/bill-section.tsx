import { useQuery } from '@tanstack/react-query';
import type { TransactionDetailView } from '@allotr/shared';
import { Button } from '@/components/buttons';
import { useBillLink } from '@/features/bill-match/use-bill-link';
import { formatDay } from '@/features/today/format';
import { errorMessage } from '@/lib/problem';
import { billMatchesQuery } from '@/lib/settings';
import { t } from '@/messages/t';

const locale = 'en';

/**
 * An expense that pays no bill but looks like one's payment (docs/ui.md §6):
 * the question, and the two answers. Nothing when there is no suggestion.
 */
export function BillSuggestion({ entry }: { entry: TransactionDetailView }) {
  const askable =
    entry.kind === 'expense' &&
    entry.billId === null &&
    entry.reversedById === null;
  const matches = useQuery({ ...billMatchesQuery, enabled: askable });
  const act = useBillLink();
  const match = matches.data?.matches.find((m) => m.entry.id === entry.id);
  if (!askable || match === undefined) return null;
  const answer = (kind: 'link' | 'decline') => {
    act.mutate({
      kind,
      billId: match.billId,
      dueOn: match.dueOn,
      entryId: entry.id,
    });
  };
  return (
    <div
      role="group"
      aria-label={t('billMatch.head')}
      className="my-2 flex flex-col gap-1 bg-chrome p-2"
    >
      <p className="font-ui wrap-anywhere">
        {t('billMatch.looksLike', {
          name: match.billName,
          date: formatDay(match.dueOn, locale),
        })}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          kind="primary"
          isDisabled={act.isPending}
          onPress={() => {
            answer('link');
          }}
        >
          {t('billMatch.accept')}
        </Button>
        <Button
          kind="plain"
          isDisabled={act.isPending}
          onPress={() => {
            answer('decline');
          }}
        >
          {t('billMatch.decline')}
        </Button>
      </div>
      {act.isError ? (
        <p role="alert" className="text-negative">
          {errorMessage(act.error)}
        </p>
      ) : null}
    </div>
  );
}
