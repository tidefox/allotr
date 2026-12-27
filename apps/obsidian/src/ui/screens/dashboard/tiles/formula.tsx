import type { ReactNode } from 'react';
import { type Money, type TodayView } from '@allotr/shared';
import { formatMoney } from '@/lib/format-money';
import { cn } from '@/lib/utils';
import { t } from '@/messages/t';
import type { CoverUsedItem } from './this-cycle-model.ts';

const money = (amount: Money) => formatMoney(amount, 'symbol', 'en');

/** Cover notes shown under the formula; the rest fold into "+N more". */
const COVER_NOTES = 2;

const f = (
  key:
    | 'onBudget'
    | 'bills'
    | 'owed'
    | 'free'
    | 'held'
    | 'base'
    | 'dailyBudgets'
    | 'divide'
    | 'perDay'
    | 'coverUsed',
) => t(`dashboardTiles.thisCycle.formula.${key}`);

/** An operator, its label and its figure: a line never breaks inside one. */
function Term({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span className={cn('whitespace-nowrap', className)}>
      {label} <b className="font-medium text-text">{children}</b>
    </span>
  );
}

/**
 * The daily number's working, every term a server figure: on-budget less
 * bills (and what is owed to people) is free money; less set-aside holds,
 * over the days left, is the daily number, which stands at the right.
 */
export function Formula({
  figures,
  daysLeft,
  coverUsed = [],
  squash = false,
  className,
}: {
  figures: TodayView;
  daysLeft: number;
  /** What other sources covered this budget period; see `coverUsedItems`. */
  coverUsed?: readonly CoverUsedItem[];
  /** On a phone, only what is divided, by how many days, and the result. */
  squash?: boolean;
  className?: string;
}) {
  const daily = figures.dailyMode === 'daily-budgets';
  const held = figures.dailyMode === 'free' && figures.held.amountMinor !== 0;
  const long = cn(squash && 'compact:hidden');
  const days = (
    <>
      {' '}
      {f('divide')} <b className="font-medium text-text">{daysLeft}</b>{' '}
      {t('dashboardTiles.thisCycle.formula.days', { count: daysLeft })}
    </>
  );
  // What the days divide carries the division, so no line starts with it.
  const divided = (label: string, value: Money) => (
    <span className="whitespace-nowrap">
      <span className={long}>{label} </span>
      <b className="font-medium text-text">{money(value)}</b>
      {days}
    </span>
  );
  return (
    <div className={cn('shrink-0 text-text-muted', className)}>
      <p className="flex items-end justify-between gap-x-4 compact:flex-wrap">
        <span className="flex min-w-0 flex-wrap gap-x-2">
          {daily ? (
            divided(f('dailyBudgets'), figures.dailyBase)
          ) : (
            <>
              <Term label={f('onBudget')} className={long}>
                {money(figures.onBudget)}
              </Term>
              <Term label={f('bills')} className={long}>
                {money(figures.reservedBills)}
              </Term>
              {figures.reservedIous.amountMinor === 0 ? null : (
                <Term label={f('owed')} className={long}>
                  {money(figures.reservedIous)}
                </Term>
              )}
              {held ? (
                <>
                  <Term label={f('free')} className={long}>
                    {money(figures.available)}
                  </Term>
                  <Term label={f('held')} className={long}>
                    {money(figures.held)}
                  </Term>
                  {divided(f('base'), figures.dailyBase)}
                </>
              ) : (
                divided(f('free'), figures.available)
              )}
            </>
          )}
        </span>
        <span className="ml-auto shrink-0 whitespace-nowrap">
          <b
            className={cn(
              'font-semibold',
              figures.liveDaily.amountMinor < 0
                ? 'text-negative'
                : 'text-positive',
            )}
          >
            {money(figures.liveDaily)}
          </b>{' '}
          {f('perDay')}
        </span>
      </p>
      {coverUsed.length === 0 ? null : (
        <p className={cn('flex flex-wrap gap-x-4', long)}>
          {coverUsed.slice(0, COVER_NOTES).map((item) => (
            <span key={`${item.budget}\u0000${item.source}`}>
              {f('coverUsed')}{' '}
              <b className="font-medium text-text">{money(item.amount)}</b>{' '}
              {t('dashboardTiles.thisCycle.formula.coverFrom', {
                budget: item.budget,
                source: item.source,
              })}
            </span>
          ))}
          {coverUsed.length > COVER_NOTES ? (
            <span>
              {t('dashboardTiles.thisCycle.formula.coverMore', {
                count: coverUsed.length - COVER_NOTES,
              })}
            </span>
          ) : null}
        </p>
      )}
    </div>
  );
}
