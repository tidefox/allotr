import { useQuery } from '@tanstack/react-query';
import type { CategoryView, WeeklyReviewView } from '@allotr/shared';
import { Amount } from '@/components/amount';
import { Bar } from '@/components/bars';
import { Row } from '@/components/row';
import type { RowColumn } from '@/components/row-columns';
import { Sheet } from '@/components/sheet';
import { KeyFigures } from '@/components/stats';
import { formatDay } from '@/features/today/format';
import { formatMoney } from '@/lib/format-money';
import { categoriesQuery } from '@/lib/ledger';
import { weeklyReviewQuery } from '@/lib/plan';
import { errorMessage } from '@/lib/problem';
import { t } from '@/messages/t';
import { moneyTrack } from '../columns.ts';
import { Fact, Facts, SectionHead } from '@/components/facts';
import { SheetStatus } from '../form-parts.tsx';

const locale = 'en';

/** The last seven days (ADR 0021). Every figure is the server's. */
export function WeeklyReviewSheet({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const review = useQuery({ ...weeklyReviewQuery, enabled: open });
  const categories = useQuery({ ...categoriesQuery, enabled: open });
  return (
    <Sheet
      isOpen={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={t('budgetGoalsIous.weekly.title')}
      closeLabel={t('budgetForms.close')}
    >
      {review.data === undefined ? (
        <SheetStatus failed={review.isError}>
          {review.isError
            ? errorMessage(review.error)
            : t('budgetGoalsIous.weekly.loading')}
        </SheetStatus>
      ) : (
        <Review
          review={review.data}
          categories={categories.data?.categories ?? []}
        />
      )}
    </Sheet>
  );
}

function Review({
  review,
  categories,
}: {
  review: WeeklyReviewView;
  categories: readonly CategoryView[];
}) {
  const nameOf = (id: string | null) =>
    id === null
      ? t('budgetGoalsIous.weekly.uncategorised')
      : (categories.find((c) => c.id === id)?.name ?? '');
  const columns: readonly RowColumn[] = [
    { width: 'minmax(0, 1fr)' },
    { width: 'calc(var(--u) * 12)' },
    { width: moneyTrack(review.topCategories.map((c) => c.amount)) },
  ];
  return (
    <div className="px-pad pt-3 pb-4">
      <p className="pb-2 text-text-muted">
        {t('budgetGoalsIous.weekly.period', {
          from: formatDay(review.from, locale),
          to: formatDay(review.to, locale),
          count: review.entries,
        })}
      </p>
      <KeyFigures
        figures={[
          {
            label: t('budgetGoalsIous.weekly.spent'),
            figure: formatMoney(review.spent, 'symbol', locale),
          },
          {
            label: t('budgetGoalsIous.weekly.previous'),
            figure: formatMoney(review.previousSpent, 'symbol', locale),
            tone: 'muted',
          },
          ...(review.adjustments === undefined
            ? []
            : [
                {
                  label: t('budgetGoalsIous.weekly.adjustments'),
                  figure: formatMoney(review.adjustments, 'symbol', locale),
                  tone: 'muted' as const,
                },
              ]),
          {
            label: t('budgetGoalsIous.weekly.leftToday'),
            figure: formatMoney(review.leftToday, 'symbol', locale),
            tone: review.leftToday.amountMinor < 0 ? 'negative' : 'positive',
          },
        ]}
      />
      <div className="mt-2">
        <SectionHead
          className="-mx-pad"
          title={t('budgetGoalsIous.weekly.topCategories')}
        />
      </div>
      {review.topCategories.length === 0 ? (
        <p className="font-ui">{t('budgetGoalsIous.weekly.noCategories')}</p>
      ) : (
        <ul className="-mx-pad">
          {review.topCategories.map((c) => (
            <li key={c.categoryId ?? 'none'}>
              <Row
                columns={columns}
                cells={[
                  <span key="n" className="font-ui">
                    {nameOf(c.categoryId)}
                  </span>,
                  // A display ratio (ADR 0030): how much of the week it is.
                  <Bar
                    key="b"
                    value={
                      review.spent.amountMinor > 0
                        ? c.amount.amountMinor / review.spent.amountMinor
                        : 0
                    }
                    label={t('budgetGoalsIous.weekly.share', {
                      name: nameOf(c.categoryId),
                    })}
                  />,
                  <Amount
                    key="a"
                    amount={c.amount}
                    className="block text-right"
                  />,
                ]}
              />
            </li>
          ))}
        </ul>
      )}
      <Facts>
        <Fact label={t('budgetGoalsIous.weekly.budgets')}>
          <span
            className={
              review.overBudget === 0 ? 'text-positive' : 'text-negative'
            }
          >
            {review.overBudget === 0
              ? t('budgetGoalsIous.weekly.onTrack')
              : t('budgetGoalsIous.weekly.overBudget', {
                  count: review.overBudget,
                })}
          </span>
        </Fact>
        {review.covered.amountMinor > 0 ? (
          <Fact label={t('budgetGoalsIous.weekly.covered')}>
            <Amount amount={review.covered} />
          </Fact>
        ) : null}
        {review.uncovered.amountMinor > 0 ? (
          <Fact label={t('budgetGoalsIous.weekly.uncovered')}>
            <Amount amount={review.uncovered} className="text-negative" />
          </Fact>
        ) : null}
      </Facts>
    </div>
  );
}
