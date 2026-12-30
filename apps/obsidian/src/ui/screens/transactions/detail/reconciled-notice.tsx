import type { AccountView } from '@allotr/shared';
import { formatTerminalDate } from '@/features/today/format';
import { t } from '@/messages/t';

const locale = 'en';

/** Says which reconciled balances a change puts off, one line per account. */
export function ReconciledNotice({
  accounts,
  done = false,
}: {
  accounts: readonly AccountView[];
  /** The change is made, rather than about to be. */
  done?: boolean;
}) {
  return (
    <div role="status" className="font-ui text-warning empty:hidden">
      {accounts.map((account) =>
        account.lastReconciledOn === null ? null : (
          <p key={account.id}>
            {t(`transactionDetail.reconciled.${done ? 'done' : 'before'}`, {
              account: account.name,
              date: formatTerminalDate(account.lastReconciledOn, locale),
            })}
          </p>
        ),
      )}
    </div>
  );
}
