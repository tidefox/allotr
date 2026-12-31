import type { AccountView, FigureView, TodayView } from '@allotr/shared';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Amount } from '@/components/amount';
import { OverlayScrollbar } from '@/components/overlay-scrollbar';
import { worthDays } from '@/features/net-worth/model';
import { accountsQuery, todayQuery } from '@/lib/ledger';
import { netWorthQuery } from '@/lib/plan';
import { cn } from '@/lib/utils';
import { t } from '@/messages/t';

const locale = 'en';

// Every balance beside the screens (docs/ui.md §3): the accounts that count
// today, the savings that never do, and the net worth at the foot. The group
// totals and the net worth are the server's figures; nothing is added here.

function Group({
  label,
  total,
  accounts,
}: {
  label: string;
  total: FigureView;
  accounts: readonly AccountView[];
}) {
  if (accounts.length === 0) return null;
  return (
    <section aria-label={label} className="pt-1">
      <div className="flex h-6 items-center justify-between gap-2 px-pad text-text-muted">
        <h2 className="truncate">{label}</h2>
        <Amount amount={total.amount} locale={locale} />
      </div>
      <ul>
        {accounts.map((account) => (
          <li key={account.id}>
            <Link
              to="/accounts"
              search={{ account: account.id }}
              title={account.name}
              className="press flex h-6 items-center justify-between gap-2 px-pad"
            >
              <span className="min-w-0 truncate font-ui">{account.name}</span>
              <Amount
                amount={account.balance}
                locale={locale}
                className={cn(
                  account.balance.amountMinor < 0 && 'text-negative',
                )}
              />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function NetWorth({ today }: { today: TodayView }) {
  // The window the accounts screen asks for, so both share one answer.
  const worth = useQuery(
    netWorthQuery(worthDays(today.cycle.openedOn, today.today)),
  );
  if (worth.data === undefined) return null;
  return (
    <p className="flex h-bar shrink-0 items-center justify-between gap-2 px-pad">
      <span className="truncate text-text-muted">
        {t('shell.accounts.netWorth')}
      </span>
      <Amount
        amount={worth.data.amount}
        locale={locale}
        className="font-semibold"
      />
    </p>
  );
}

export function SidebarAccounts() {
  const accounts = useQuery(accountsQuery);
  const today = useQuery(todayQuery);
  const open = (accounts.data?.accounts ?? []).filter((a) => !a.archived);
  const totals = accounts.data?.totals;
  return (
    <div className="flex min-h-0 flex-1 flex-col bg-canvas">
      <OverlayScrollbar label={t('shell.accounts.scroll')} className="flex-1">
        {totals === undefined ? null : (
          <div className="pt-1">
            <Group
              label={t('shell.accounts.on')}
              total={totals.on}
              accounts={open.filter((a) => a.budgetGroup === 'on')}
            />
            <Group
              label={t('shell.accounts.off')}
              total={totals.off}
              accounts={open.filter((a) => a.budgetGroup === 'off')}
            />
          </div>
        )}
      </OverlayScrollbar>
      {today.data === undefined ? null : <NetWorth today={today.data} />}
    </div>
  );
}
