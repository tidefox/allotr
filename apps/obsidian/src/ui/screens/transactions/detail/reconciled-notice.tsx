import type { AccountView } from '@allotr/shared';
import { formatTerminalDate } from '@/features/today/format';
import { t } from '@/messages/t';

const locale = 'en';

/** Says which reconciled balances a change puts off, one line per account. */
export function ReconciledNotice({
  accounts,
  when = 'before',
}: {
  accounts: readonly AccountView[];
  /**
   * A change about to be made, one that is made, or an entry not saved yet.
   */
  when?: 'before' | 'done' | 'new';
}) {
  return (
    <div role="status" className="font-ui text-warning empty:hidden">
      {accounts.map((account) =>
        account.lastReconciledOn === null ? null : (
          <p key={account.id}>
            {t(`transactionDetail.reconciled.${when}`, {
              account: account.name,
              date: formatTerminalDate(account.lastReconciledOn, locale),
            })}
          </p>
        ),
      )}
    </div>
  );
}
