import { Button } from '@/components/buttons';
import { t } from '@/messages/t';

/** A tile body for a failed read, with a retry. */
export function TabFailed({ retry }: { retry: () => void }) {
  return (
    <div role="alert" className="flex items-center gap-2 py-2">
      <span className="text-negative">{t('budgetGoalsIous.loadFailed')}</span>
      <Button onPress={retry}>{t('budgetGoalsIous.retry')}</Button>
    </div>
  );
}
