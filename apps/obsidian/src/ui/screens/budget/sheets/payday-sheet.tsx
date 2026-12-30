import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Input, Label, Text, TextField } from 'react-aria-components';
import type {
  AccountView,
  BudgetStatusView,
  CategoryView,
  PaydayPlanView,
} from '@allotr/shared';
import { ChoiceField, fieldClass } from '@/components/form-fields';
import { Sheet } from '@/components/sheet';
import { KeyFigures } from '@/components/stats';
import {
  initialTexts,
  lineKey,
  overPlanned,
  toConfirmBody,
} from '@/features/payday/lines';
import { budgetQueryKeys, budgetsQuery } from '@/lib/budgets';
import { formatMoney } from '@/lib/format-money';
import { accountsQuery, categoriesQuery } from '@/lib/ledger';
import { paydayPlanQuery, confirmPaydayPlan } from '@/lib/plan';
import { errorMessage } from '@/lib/problem';
import { t } from '@/messages/t';
import { SectionHead } from '@/components/facts';
import { More, SheetForm, SheetStatus } from '../form-parts.tsx';

const locale = 'en';

type Line = PaydayPlanView['lines'][number];

/**
 * The payday sheet (ADR 0021): where the paycheck goes, then one amount per
 * budget, confirmed in one request. The server suggests every figure and
 * does the posting; only the amounts being typed are added up, to say when
 * they pass what there is to plan.
 */
export function PaydaySheet({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const plan = useQuery({ ...paydayPlanQuery, enabled: open });
  const budgets = useQuery({ ...budgetsQuery, enabled: open });
  const categories = useQuery({ ...categoriesQuery, enabled: open });
  const accounts = useQuery({ ...accountsQuery, enabled: open });
  const ready =
    plan.data !== undefined &&
    budgets.data !== undefined &&
    categories.data !== undefined &&
    accounts.data !== undefined;
  const failure =
    plan.error ?? budgets.error ?? categories.error ?? accounts.error;
  return (
    <Sheet
      isOpen={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={t('budgetGoalsIous.payday.title')}
      closeLabel={t('budgetForms.close')}
    >
      {ready ? (
        <PlanForm
          plan={plan.data}
          budgets={budgets.data}
          categories={categories.data.categories}
          accounts={accounts.data.accounts}
          onClose={onClose}
        />
      ) : (
        <SheetStatus failed={failure !== null}>
          {failure === null
            ? t('budgetGoalsIous.payday.loading')
            : errorMessage(failure)}
        </SheetStatus>
      )}
    </Sheet>
  );
}

function PlanForm({
  plan,
  budgets,
  categories,
  accounts,
  onClose,
}: {
  plan: PaydayPlanView;
  budgets: BudgetStatusView;
  categories: readonly CategoryView[];
  accounts: readonly AccountView[];
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const open = accounts.filter((a) => !a.archived);
  const spending = open.filter((a) => a.budgetGroup === 'on');
  const saving = open.filter((a) => a.budgetGroup === 'off');
  const [initial] = useState(() => initialTexts(plan.lines, locale));
  const [texts, setTexts] = useState(initial);
  const [from, setFrom] = useState(spending[0]?.id ?? '');
  const [to, setTo] = useState(saving[0]?.id ?? '');
  const [invalid, setInvalid] = useState<readonly string[]>([]);
  const [more, setMore] = useState(false);
  const confirm = useMutation({
    mutationFn: confirmPaydayPlan,
    onSuccess: () => {
      for (const queryKey of [
        ...budgetQueryKeys,
        ['accounts'],
        ['transactions'],
      ])
        void queryClient.invalidateQueries({ queryKey });
      onClose();
    },
  });
  const hasSavings = plan.savings.amountMinor > 0;
  const moves = hasSavings && from !== '' && to !== '';

  if (plan.income.amountMinor <= 0)
    return <SheetStatus>{t('budgetGoalsIous.payday.noIncome')}</SheetStatus>;

  const nameOf = (line: Line) =>
    line.budgetId !== null
      ? (budgets.budgets.find((b) => b.id === line.budgetId)?.name ?? '')
      : (categories.find((c) => c.id === line.categoryId)?.name ?? '');
  const accountName = (id: string) =>
    accounts.find((a) => a.id === id)?.name ?? '';

  const over = overPlanned(plan, texts, locale);

  const submit = () => {
    const result = toConfirmBody(
      plan.lines,
      texts,
      plan.income.currency,
      locale,
      moves ? { fromAccountId: from, toAccountId: to } : undefined,
    );
    setInvalid(result.ok ? [] : result.invalid);
    if (result.ok) confirm.mutate(result.body);
  };

  return (
    <SheetForm
      onSubmit={submit}
      onClose={onClose}
      pending={confirm.isPending}
      error={confirm.isError ? errorMessage(confirm.error) : null}
      submitLabel={t('budgetGoalsIous.payday.confirm')}
    >
      <KeyFigures
        figures={[
          {
            label: t('budgetGoalsIous.payday.income'),
            figure: formatMoney(plan.income, 'symbol', locale),
          },
          ...(hasSavings
            ? [
                {
                  label: t('budgetGoalsIous.payday.savings'),
                  figure: formatMoney(plan.savings, 'symbol', locale),
                },
              ]
            : []),
          ...(plan.bills.amountMinor !== 0
            ? [
                {
                  label: t('budgetGoalsIous.payday.bills'),
                  figure: formatMoney(plan.bills, 'symbol', locale),
                },
              ]
            : []),
          {
            label: t('budgetGoalsIous.payday.toPlan'),
            figure: formatMoney(plan.toPlan, 'symbol', locale),
            ...(plan.toPlan.amountMinor < 0
              ? { tone: 'negative' as const }
              : {}),
          },
        ]}
      />
      {!hasSavings ? null : saving.length === 0 ? (
        <p className="font-ui text-text-muted">
          {t('budgetGoalsIous.payday.noSavingsAccount')}
        </p>
      ) : (
        <More
          open={more}
          onToggle={() => {
            setMore(!more);
          }}
          summary={[
            t('budgetGoalsIous.payday.route', {
              from: accountName(from),
              to: accountName(to),
            }),
          ]}
        >
          <ChoiceField
            label={t('budgetGoalsIous.payday.from')}
            value={from}
            choices={spending.map((a) => ({ id: a.id, label: a.name }))}
            placeholder=""
            onChange={setFrom}
          />
          <ChoiceField
            label={t('budgetGoalsIous.payday.to')}
            value={to}
            choices={saving.map((a) => ({ id: a.id, label: a.name }))}
            placeholder=""
            onChange={setTo}
          />
        </More>
      )}
      {plan.lines.length === 0 ? (
        <p className="font-ui text-text-muted">
          {t('budgetGoalsIous.payday.noLines')}
        </p>
      ) : (
        <div className="flex flex-col gap-1">
          <SectionHead
            className="-mx-pad"
            title={t('budgetGoalsIous.payday.budgets')}
          />
          {plan.lines.map((line) => {
            const key = lineKey(line);
            return (
              <PlanLine
                key={key}
                name={nameOf(line)}
                hint={hintOf(line, texts[key] !== initial[key])}
                value={texts[key] ?? ''}
                invalid={invalid.includes(key)}
                onChange={(value) => {
                  setTexts((current) => ({ ...current, [key]: value }));
                  setInvalid((now) => now.filter((other) => other !== key));
                }}
              />
            );
          })}
        </div>
      )}
      <p role="status" className="font-ui text-warning empty:hidden">
        {over === null
          ? null
          : t(
              `budgetGoalsIous.payday.${plan.toPlan.amountMinor < 0 ? 'short' : 'over'}`,
              { amount: formatMoney(over, 'symbol', locale) },
            )}
      </p>
    </SheetForm>
  );
}

/** What a budget had before the amount was changed, or what is usual. */
function hintOf(line: Line, changed: boolean): string {
  if (line.current.amountMinor > 0)
    return changed
      ? t('budgetGoalsIous.payday.was', {
          amount: formatMoney(line.current, 'symbol', locale),
        })
      : '';
  return line.suggested.amountMinor > 0
    ? t('budgetGoalsIous.payday.usual', {
        amount: formatMoney(line.suggested, 'symbol', locale),
      })
    : '';
}

/** `Food  was $480.00  [500.00]`: one budget, its amount on the right. */
function PlanLine({
  name,
  hint,
  value,
  invalid,
  onChange,
}: {
  name: string;
  hint: string;
  value: string;
  invalid: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <TextField value={value} onChange={onChange} isInvalid={invalid}>
      <div className="grid grid-cols-[minmax(0,1fr)_calc(var(--u)*13)] items-center gap-x-2">
        <Label className="flex min-w-0 items-baseline justify-between gap-2">
          <span className="truncate font-ui">{name}</span>{' '}
          <span className="shrink-0 text-text-muted">{hint}</span>
        </Label>
        <Input inputMode="decimal" className={`${fieldClass} text-right`} />
      </div>
      {invalid ? (
        <Text slot="errorMessage" className="block text-right text-negative">
          {t('budgetGoalsIous.payday.amountError')}
        </Text>
      ) : null}
    </TextField>
  );
}
