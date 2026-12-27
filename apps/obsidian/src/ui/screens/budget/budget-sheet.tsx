import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  formatMoneyInput,
  type BudgetView,
  type CategoryView,
  type Money,
} from '@allotr/shared';
import { ChoiceField, TextField } from '@/components/form-fields';
import { Sheet } from '@/components/sheet';
import { amountExample } from '@/features/quick-entry/draft';
import { budgetQueryKeys, createBudget, updateBudget } from '@/lib/budgets';
import { errorMessage } from '@/lib/problem';
import { t } from '@/messages/t';
import { More, SegmentField, SheetForm } from './form-parts.tsx';
import { typedMoney } from './money-text.ts';
import { useErrors, type FieldErrors } from './use-errors.ts';

export type BudgetSheetMode =
  | Readonly<{ kind: 'create'; categories: readonly CategoryView[] }>
  | Readonly<{
      kind: 'sub';
      parent: BudgetView;
      categories: readonly CategoryView[];
    }>
  | Readonly<{ kind: 'edit'; budget: BudgetView }>;

type Kind = BudgetView['mode'];
type Leftover = BudgetView['leftover'];

const locale = 'en';

function titleOf(mode: BudgetSheetMode): string {
  if (mode.kind === 'create') return t('budgetBudgets.sheet.newTitle');
  if (mode.kind === 'sub')
    return t('budgetBudgets.sheet.subTitle', { name: mode.parent.name });
  return t('budgetBudgets.sheet.editTitle', { name: mode.budget.name });
}

/** What the server does when it is not told (docs/domain.md "Budgets"). */
const usualLeftover = (kind: Kind): Leftover =>
  kind === 'set-aside' ? 'carry' : 'free';

/** The amount to start from; budgets are planned in the default currency. */
function startAmount(budget: BudgetView | null, currency: string): string {
  if (budget === null) return '';
  const amount =
    budget.amount.currency === currency ? budget.amount : budget.planned;
  return formatMoneyInput(amount, locale);
}

/**
 * Adds a budget, adds one under another, or edits one: what it counts, how
 * much and which kind; the name and the leftover rule behind `more`. The
 * Buffer has an amount only.
 */
export function BudgetSheet({
  mode,
  currency,
  onClose,
}: {
  mode: BudgetSheetMode;
  /** The default currency; budgets are planned in it. */
  currency: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const editing = mode.kind === 'edit' ? mode.budget : null;
  const buffer = editing?.target.kind === 'buffer';
  const choices =
    mode.kind === 'edit'
      ? []
      : mode.categories.map((c) => ({ id: c.id, label: c.name }));
  const [only, second] = choices;
  const [categoryId, setCategoryId] = useState(
    second === undefined ? (only?.id ?? '') : '',
  );
  const [name, setName] = useState(editing?.name ?? '');
  const [amount, setAmount] = useState(() => startAmount(editing, currency));
  const [kind, setKind] = useState<Kind>(editing?.mode ?? 'daily');
  const [leftover, setLeftover] = useState<Leftover>(
    editing?.leftover ?? 'free',
  );
  // The leftover rule follows the kind until it is chosen.
  const [ruled, setRuled] = useState(
    editing !== null && editing.leftover !== usualLeftover(editing.mode),
  );
  const [more, setMore] = useState(false);
  const { errors, check, clear } = useErrors<'category' | 'amount'>();

  const save = useMutation({
    mutationFn: (value: Money) => {
      if (editing !== null && buffer)
        return updateBudget(editing.id, { amount: value });
      const chosen = choices.find((c) => c.id === categoryId);
      const body = {
        name: name.trim() || (editing?.name ?? chosen?.label ?? ''),
        amount: value,
        mode: kind,
        leftover,
      };
      return editing === null
        ? createBudget({ ...body, target: { kind: 'category', categoryId } })
        : updateBudget(editing.id, body);
    },
    onSuccess: () => {
      for (const queryKey of budgetQueryKeys)
        void queryClient.invalidateQueries({ queryKey });
      onClose();
    },
  });

  const submit = () => {
    const next: FieldErrors<'category' | 'amount'> = {};
    if (editing === null && categoryId === '')
      next.category = t('budgetBudgets.sheet.categoryRequired');
    const value = typedMoney(amount, currency);
    // Only the Buffer may hold nothing.
    const least = buffer ? 0 : 1;
    if (value === null || value.amountMinor < least)
      next.amount = t(
        buffer ? 'budgetForms.amountOrZero' : 'budgetForms.amountError',
        { example: amountExample(currency, locale) },
      );
    if (!check(next) || value === null) return;
    save.mutate(value);
  };

  return (
    <Sheet
      isOpen
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={titleOf(mode)}
      closeLabel={t('budgetForms.close')}
    >
      <SheetForm
        onSubmit={submit}
        onClose={onClose}
        pending={save.isPending}
        error={save.isError ? errorMessage(save.error) : null}
        submitLabel={
          editing === null
            ? t('budgetBudgets.sheet.create')
            : t('budgetBudgets.sheet.save')
        }
      >
        {editing !== null ? null : choices.length === 0 ? (
          <p className="font-ui text-text-muted">
            {t('budgetBudgets.sheet.noCategories')}
          </p>
        ) : (
          <ChoiceField
            label={t('budgetBudgets.sheet.category')}
            value={categoryId}
            choices={choices}
            placeholder={t('budgetBudgets.sheet.categoryPick')}
            onChange={(id) => {
              setCategoryId(id);
              clear('category');
            }}
            error={errors.category}
          />
        )}
        <TextField
          label={t('budgetBudgets.sheet.amount', { currency })}
          value={amount}
          onChange={(text) => {
            setAmount(text);
            clear('amount');
          }}
          error={errors.amount}
          inputMode="decimal"
          autoFocus={editing !== null}
        />
        {buffer ? null : (
          <>
            <SegmentField
              label={t('budgetBudgets.sheet.mode')}
              value={kind}
              options={[
                { id: 'daily', label: t('budgetBudgets.sheet.modeDaily') },
                {
                  id: 'set-aside',
                  label: t('budgetBudgets.sheet.modeSetAside'),
                },
              ]}
              hint={t(
                kind === 'daily'
                  ? 'budgetBudgets.sheet.modeDailyHint'
                  : 'budgetBudgets.sheet.modeSetAsideHint',
              )}
              onChange={(next) => {
                setKind(next);
                if (!ruled) setLeftover(usualLeftover(next));
              }}
            />
            <More
              open={more}
              onToggle={() => {
                setMore(!more);
              }}
              summary={[
                name.trim(),
                t(
                  leftover === 'carry'
                    ? 'budgetBudgets.sheet.leftoverCarrySummary'
                    : 'budgetBudgets.sheet.leftoverFreeSummary',
                ),
              ]}
            >
              <TextField
                label={t('budgetBudgets.sheet.name')}
                value={name}
                onChange={setName}
                placeholder={
                  choices.find((c) => c.id === categoryId)?.label ??
                  t('budgetBudgets.sheet.namePlaceholder')
                }
              />
              <SegmentField
                label={t('budgetBudgets.sheet.leftover')}
                value={leftover}
                options={[
                  {
                    id: 'free',
                    label: t('budgetBudgets.sheet.leftoverFree'),
                  },
                  {
                    id: 'carry',
                    label: t('budgetBudgets.sheet.leftoverCarry'),
                  },
                ]}
                onChange={(next) => {
                  setLeftover(next);
                  setRuled(true);
                }}
              />
            </More>
          </>
        )}
      </SheetForm>
    </Sheet>
  );
}
