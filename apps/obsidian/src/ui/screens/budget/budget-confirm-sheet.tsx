import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { BudgetView } from '@allotr/shared';
import { Sheet } from '@/components/sheet';
import { budgetQueryKeys, deleteBudget, endBudget } from '@/lib/budgets';
import { errorMessage } from '@/lib/problem';
import { t } from '@/messages/t';
import { SheetForm } from './form-parts.tsx';

/** Confirms ending a budget from this period, or deleting one outright. */
export function BudgetConfirmSheet({
  action,
  budget,
  onClose,
}: {
  action: 'end' | 'delete';
  budget: BudgetView;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const run = useMutation({
    mutationFn: () =>
      action === 'end' ? endBudget(budget.id) : deleteBudget(budget.id),
    onSuccess: () => {
      for (const queryKey of budgetQueryKeys)
        void queryClient.invalidateQueries({ queryKey });
      onClose();
    },
  });
  return (
    <Sheet
      isOpen
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t(`budgetBudgets.confirm.${action}Title`, { name: budget.name })}
      closeLabel={t('budgetForms.close')}
    >
      <SheetForm
        onSubmit={() => {
          run.mutate();
        }}
        onClose={onClose}
        pending={run.isPending}
        pendingLabel={t('budgetBudgets.confirm.working')}
        error={run.isError ? errorMessage(run.error) : null}
        submitLabel={t(`budgetBudgets.confirm.${action}Action`)}
      >
        <p className="font-ui">{t(`budgetBudgets.confirm.${action}Body`)}</p>
      </SheetForm>
    </Sheet>
  );
}
