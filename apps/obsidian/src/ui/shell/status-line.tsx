import { useIsFetching, useQuery } from '@tanstack/react-query';
import { useLocation } from '@tanstack/react-router';
import { formatTerminalDay } from '@/features/today/format';
import { todayQuery } from '@/lib/ledger';
import { cn } from '@/lib/utils';
import { t } from '@/messages/t';
import { cycleDays } from './summary-math.ts';
import { screenOf } from './title-strip.tsx';

// The status line, from 600 px (docs/ui.md §3): mode block, cycle day,
// payday, currency, key hints and sync state. Days are dates, not money, so
// the cycle day is counted here from the server's dates.

const seg = 'flex h-full items-center border-r px-2.5';

const timeFormat = new Intl.DateTimeFormat('en', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export function StatusLine() {
  const todayQueryState = useQuery({ ...todayQuery });
  const today = todayQueryState.data;
  const screen = screenOf(useLocation().pathname);
  const fetching = useIsFetching() > 0;
  const sync = fetching ? 'syncing' : 'synced';
  const syncedAt = todayQueryState.dataUpdatedAt;
  return (
    <footer
      aria-label={t('shell.slots.status')}
      data-slot="status"
      className="hidden h-status items-stretch overflow-hidden border-t bg-chrome text-tiny whitespace-nowrap text-text-muted medium:col-span-full medium:row-start-5 medium:flex"
    >
      <span
        className={cn(
          seg,
          'border-r-0 bg-primary font-bold tracking-[0.06em] text-on-primary',
        )}
      >
        {t(`shell.status.mode.${screen}`)}
      </span>
      {today === undefined ? null : (
        <>
          <span className={seg}>
            {t('shell.status.cycleDay', {
              ...cycleDays(today.cycle.openedOn, today.today, today.cycleEnd),
            })}
          </span>
          <span className={seg}>
            {t('shell.status.payday', {
              date: formatTerminalDay(today.cycleEnd, 'en'),
              count: today.daysLeft,
            })}
          </span>
          <span className={seg}>{today.onBudget.currency}</span>
        </>
      )}
      <span data-key-hints className={cn(seg, 'min-w-0')}>
        <span className="truncate">{t('shell.status.keys')}</span>
      </span>
      <span className="ml-auto flex items-center gap-3 border-l px-2.5">
        <span role="status" className="flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className={sync === 'synced' ? 'text-positive' : 'text-text-muted'}
          >
            ●
          </span>
          {sync === 'synced' && syncedAt > 0
            ? t('shell.status.syncedAt', {
                time: timeFormat.format(new Date(syncedAt)),
              })
            : t(`shell.status.${sync}`)}
        </span>
      </span>
    </footer>
  );
}
