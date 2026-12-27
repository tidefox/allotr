import { useQuery } from '@tanstack/react-query';
import { accountsQuery, categoriesQuery } from '@/lib/ledger';
import { BillSheet } from '@/screens/budget/bill-sheet.tsx';
import { IouSheet } from '@/screens/budget/iou-sheets.tsx';
import { PaydaySheet } from '@/screens/budget/sheets/payday-sheet.tsx';
import { loggedFromTransaction } from './logged.ts';
import { closeNewForm, showLogged, useCommandState } from './store.ts';

/**
 * The sheets of what is created less often: a bill, an IOU and the payday
 * plan, opened from the palette and from their own screens.
 */
export function NewFormHost() {
  const { newForm } = useCommandState();
  // Only while a form is open, so a page load sends no calls from here.
  const isIou = newForm === 'iou';
  const accounts = useQuery({ ...accountsQuery, enabled: isIou }).data
    ?.accounts;
  const categories = useQuery({ ...categoriesQuery, enabled: isIou }).data
    ?.categories;
  const close = () => {
    closeNewForm();
  };

  if (newForm === 'bill') return <BillSheet onClose={close} />;
  if (newForm === 'payday') return <PaydaySheet open onClose={close} />;
  if (newForm !== 'iou') return null;
  return (
    <IouSheet
      flow={{ kind: 'loan' }}
      onClose={close}
      onRecorded={(created) => {
        const logged = loggedFromTransaction(
          created.transaction,
          accounts ?? [],
          categories ?? [],
        );
        if (logged !== null) showLogged(logged);
      }}
    />
  );
}
