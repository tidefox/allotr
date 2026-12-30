import { useQuery } from '@tanstack/react-query';
import type { BillMatchEntryView } from '@allotr/shared';
import { Amount } from '@/components/amount';
import { Button, inRowClass, Tag } from '@/components/buttons';
import { SectionHead } from '@/components/facts';
import { FormMessage } from '@/components/form-message';
import { useBillLink } from '@/features/bill-match/use-bill-link';
import { formatDay, formatTerminalDate } from '@/features/today/format';
import { errorMessage } from '@/lib/problem';
import { billCandidatesQuery } from '@/lib/settings';
import { t } from '@/messages/t';
import type { DueItem } from './bills-model.ts';

const locale = 'en';

/**
 * "Already logged?" on an open due date: the entries that look like its
 * payment first, then others the user can link instead of recording one.
 */
export function BillCandidates({
  due,
  onLinked,
}: {
  due: DueItem;
  onLinked: () => void;
}) {
  const found = useQuery(billCandidatesQuery(due.billId, due.dueOn)).data;
  const act = useBillLink();
  if (found === undefined) return null;
  if (found.likely.length + found.others.length === 0) return null;

  const row = (entry: BillMatchEntryView, likely: boolean) => {
    const date = formatDay(entry.occurredOn, locale);
    const says = entry.note ?? entry.payee ?? t('billMatch.noNote');
    const run = (kind: 'link' | 'part' | 'decline') => {
      act.mutate(
        { kind, billId: due.billId, dueOn: due.dueOn, entryId: entry.id },
        kind === 'decline' ? {} : { onSuccess: onLinked },
      );
    };
    // Less than what is left: it may be only a part.
    const less = entry.amount.amountMinor < due.amount.amountMinor;
    return (
      <li key={entry.id} className="py-1">
        <div className="flex items-center gap-2">
          <span className="shrink-0 text-text-muted">
            {formatTerminalDate(entry.occurredOn, locale)}
          </span>
          <span className="min-w-0 flex-1 truncate font-ui" title={says}>
            {says}
          </span>
          <Amount amount={entry.amount} />
          <Button
            kind={likely ? 'primary' : 'plain'}
            className={inRowClass}
            aria-label={t('billMatch.linkOf', { name: due.name, date })}
            isDisabled={act.isPending}
            onPress={() => {
              run('link');
            }}
          >
            {t('billMatch.link')}
          </Button>
        </div>
        {likely || less ? (
          <div className="flex items-center gap-2">
            {likely ? (
              <>
                <Tag tone="warning">{t('billMatch.likely')}</Tag>
                <Button
                  kind="bare"
                  className="text-text-muted"
                  isDisabled={act.isPending}
                  onPress={() => {
                    run('decline');
                  }}
                >
                  {t('billMatch.decline')}
                </Button>
              </>
            ) : null}
            {less ? (
              <Button
                kind="bare"
                className="ml-auto text-text-muted"
                aria-label={t('billMatch.partOf', { name: due.name, date })}
                isDisabled={act.isPending}
                onPress={() => {
                  run('part');
                }}
              >
                {t('billMatch.part')}
              </Button>
            ) : null}
          </div>
        ) : null}
      </li>
    );
  };

  return (
    <>
      <SectionHead className="-mx-pad" title={t('billMatch.head')} />
      <FormMessage message={act.isError ? errorMessage(act.error) : null} />
      <ul>
        {found.likely.map((entry) => row(entry, true))}
        {found.others.map((entry) => row(entry, false))}
      </ul>
    </>
  );
}
