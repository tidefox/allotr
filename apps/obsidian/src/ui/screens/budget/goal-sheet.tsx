import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  formatMoneyInput,
  type CreateGoalBody,
  type GoalView,
  type LocalDate,
} from '@allotr/shared';
import { ChoiceField, TextField } from '@/components/form-fields';
import { Sheet } from '@/components/sheet';
import { amountExample } from '@/features/quick-entry/draft';
import {
  createGoal,
  goalsQuery,
  poolQueryKeys,
  poolsQuery,
  updateGoal,
} from '@/lib/budgets';
import { accountsQuery, todayQuery } from '@/lib/ledger';
import { errorMessage } from '@/lib/problem';
import { t } from '@/messages/t';
import { goalDates, presetOf, ON_A_DATE } from './date-presets.ts';
import { DateChoice, SheetForm, SheetStatus } from './form-parts.tsx';
import { toGoalBody, whereChoices, type GoalField } from './goals-model.ts';
import { useErrors } from './use-errors.ts';

const locale = 'en';

/** A new goal (an earmark on a savings pool or account), or `goal` edited. */
export function GoalSheet({
  open,
  goal,
  onClose,
}: {
  open: boolean;
  goal?: GoalView | undefined;
  onClose: () => void;
}) {
  const goals = useQuery(goalsQuery);
  const pools = useQuery(poolsQuery);
  const accounts = useQuery(accountsQuery);
  const today = useQuery(todayQuery);
  const loaded =
    goals.data !== undefined &&
    pools.data !== undefined &&
    accounts.data !== undefined &&
    today.data !== undefined;
  return (
    <Sheet
      isOpen={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={
        goal === undefined
          ? t('budgetGoalsIous.goals.form.title')
          : t('budgetGoalsIous.goals.form.editTitle', { name: goal.name })
      }
      closeLabel={t('budgetForms.close')}
    >
      {loaded ? (
        <GoalForm
          key={goal?.id}
          goal={goal}
          choices={whereChoices(
            goals.data.goals,
            pools.data.pools,
            accounts.data.accounts,
            (name) => t('budgetGoalsIous.goals.form.pool', { name }),
          )}
          currency={goal?.target.currency ?? today.data.available.currency}
          today={today.data.today}
          onClose={onClose}
        />
      ) : (
        <SheetStatus>{t('budgetForms.loading')}</SheetStatus>
      )}
    </Sheet>
  );
}

function GoalForm({
  goal,
  choices,
  currency,
  today,
  onClose,
}: {
  goal: GoalView | undefined;
  choices: ReturnType<typeof whereChoices>;
  currency: string;
  today: LocalDate;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const presets = goalDates(today);
  const [name, setName] = useState(goal?.name ?? '');
  const [where, setWhere] = useState(choices[0]?.id ?? '');
  const [amount, setAmount] = useState(
    goal === undefined ? '' : formatMoneyInput(goal.target, locale),
  );
  const [date, setDate] = useState<string>(goal?.targetOn ?? '');
  const [typing, setTyping] = useState(presetOf(presets, date) === ON_A_DATE);
  const { errors, check, clear } = useErrors<GoalField>();
  const save = useMutation({
    mutationFn: (body: CreateGoalBody) =>
      goal === undefined
        ? createGoal(body)
        : updateGoal(goal.id, {
            name: body.name,
            targetMinor: body.target.amountMinor,
            targetOn: body.targetOn ?? null,
          }),
    onSuccess: () => {
      for (const queryKey of poolQueryKeys)
        void queryClient.invalidateQueries({ queryKey });
      onClose();
    },
  });
  const texts: Record<GoalField, string> = {
    name: t('budgetGoalsIous.goals.form.errors.name'),
    where: t('budgetGoalsIous.goals.form.errors.where'),
    amount: t('budgetGoalsIous.goals.form.errors.amount', {
      example: amountExample(currency, locale),
    }),
    date: t('budgetForms.dateError'),
  };
  const submit = () => {
    // An edit keeps its earmark, so the picker is skipped.
    const result = toGoalBody(
      { name, where: goal === undefined ? where : 'pool:-', amount, date },
      currency,
      locale,
    );
    if (result.ok) {
      check({});
      save.mutate(result.body);
      return;
    }
    check(
      Object.fromEntries(
        (Object.keys(result.errors) as GoalField[]).map((f) => [f, texts[f]]),
      ),
    );
  };

  if (goal === undefined && choices.length === 0)
    return <SheetStatus>{t('budgetGoalsIous.goals.form.none')}</SheetStatus>;

  return (
    <SheetForm
      onSubmit={submit}
      onClose={onClose}
      pending={save.isPending}
      error={save.isError ? errorMessage(save.error) : null}
      submitLabel={t(
        goal === undefined
          ? 'budgetGoalsIous.goals.form.submit'
          : 'budgetGoalsIous.goals.form.save',
      )}
    >
      <TextField
        label={t('budgetGoalsIous.goals.form.name')}
        value={name}
        autoFocus
        error={errors.name}
        onChange={(text) => {
          setName(text);
          clear('name');
        }}
      />
      <TextField
        label={t('budgetGoalsIous.goals.form.amount', { currency })}
        value={amount}
        inputMode="decimal"
        error={errors.amount}
        onChange={(text) => {
          setAmount(text);
          clear('amount');
        }}
      />
      {goal === undefined ? (
        <ChoiceField
          label={t('budgetGoalsIous.goals.form.where')}
          value={where}
          choices={choices}
          placeholder={t('budgetGoalsIous.goals.form.wherePlaceholder')}
          error={errors.where}
          onChange={(id) => {
            setWhere(id);
            clear('where');
          }}
        />
      ) : null}
      <DateChoice
        label={t('budgetGoalsIous.goals.form.date')}
        value={date}
        presets={presets}
        typing={typing}
        error={errors.date}
        onChange={(value, typed) => {
          setDate(value);
          setTyping(typed);
          clear('date');
        }}
      />
    </SheetForm>
  );
}
