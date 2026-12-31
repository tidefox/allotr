import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { GoalView, LocalDate } from '@allotr/shared';
import { Chart } from '@/charts/chart';
import { Bar, SkeletonTile, type SeriesColor } from '@/components/bars';
import { Button } from '@/components/buttons';
import { FormMessage } from '@/components/form-message';
import { Grid, Stack, Tile } from '@/components/layout';
import { MenuButton, MenuItem } from '@/components/menu';
import { Figure } from '@/components/pixels';
import { EmptyState } from '@/components/states';
import { IconAddLine, IconMore2Line } from '@/generated/icons';
import { formatDay, formatTerminalDate } from '@/features/today/format';
import {
  goalsQuery,
  poolQueryKeys,
  poolsQuery,
  updateGoal,
} from '@/lib/budgets';
import { formatMoney } from '@/lib/format-money';
import { accountsQuery, todayQuery } from '@/lib/ledger';
import { errorMessage } from '@/lib/problem';
import { progressText } from '@/lib/share-text';
import { cn } from '@/lib/utils';
import { t } from '@/messages/t';
import { barFraction } from '@/shell/summary-math';
import { GoalSheet } from './goal-sheet.tsx';
import { goalChart, goalSpan, type GoalSpan } from './goals-model.ts';
import { MoveMoneySheet } from './move-money-sheet.tsx';
import { StripAdd } from './strip-add.tsx';
import { TabFailed } from './tab-failed.tsx';

const locale = 'en';

type Open =
  | Readonly<{ sheet: 'new' }>
  | Readonly<{ sheet: 'edit' | 'add'; goal: GoalView }>;

// Goals (docs/ui.md §6): one tile per goal with what is saved, a bar, what is
// still to go and the line to the target. Every figure is the server's; the
// bar is a ratio of two of them.
export function GoalsTab() {
  const goals = useQuery(goalsQuery);
  const today = useQuery(todayQuery);
  const pools = useQuery(poolsQuery);
  const accounts = useQuery(accountsQuery);
  const [open, setOpen] = useState<Open | null>(null);
  const list = goals.data?.goals;
  const add = () => {
    setOpen({ sheet: 'new' });
  };
  const close = () => {
    setOpen(null);
  };
  const where = (goal: GoalView): string =>
    (goal.poolId === null
      ? accounts.data?.accounts.find((a) => a.id === goal.accountId)?.name
      : pools.data?.pools.find((p) => p.id === goal.poolId)?.name) ?? '';
  /** The accounts that count toward a goal. */
  const holds = (goal: GoalView): readonly string[] =>
    goal.accountId !== null
      ? [goal.accountId]
      : (pools.data?.pools.find((p) => p.id === goal.poolId)?.accountIds ?? []);

  return (
    <>
      <StripAdd
        label={t('budgetGoalsIous.goals.addLabel')}
        text={t('budgetGoalsIous.goals.addShort')}
        onPress={add}
      />
      {goals.isError || list === undefined || list.length === 0 ? (
        <Stack className="min-h-full">
          {list === undefined && !goals.isError ? (
            <SkeletonTile rows={4} />
          ) : (
            <Tile title={t('budgetGoalsIous.goals.title')} primary>
              {goals.isError ? (
                <TabFailed
                  retry={() => {
                    void goals.refetch();
                  }}
                />
              ) : (
                <div className="-mx-pad">
                  <EmptyState
                    title={t('budgetGoalsIous.goals.empty')}
                    hint={t('budgetGoalsIous.goals.emptyHint')}
                    action={
                      <Button icon={IconAddLine} kind="plain" onPress={add}>
                        {t('budgetGoalsIous.goals.addShort')}
                      </Button>
                    }
                  />
                </div>
              )}
            </Tile>
          )}
        </Stack>
      ) : (
        // Tiles are as tall as what they hold; the last pane takes the rest.
        <Stack className="min-h-full">
          <Grid className="cols3:grid-cols-6 cols4:grid-cols-6">
            {list.map((goal, index) => (
              <GoalTile
                key={goal.id}
                goal={goal}
                first={index === 0}
                today={today.data?.today}
                where={where(goal)}
                color={`series-${String((index % 8) + 1)}` as SeriesColor}
                span={goalSpan(list.length, index)}
                onOpen={(sheet) => {
                  setOpen({ sheet, goal });
                }}
              />
            ))}
          </Grid>
          <div aria-hidden="true" className="bg-canvas" />
        </Stack>
      )}
      {open === null ? null : open.sheet === 'add' ? (
        <MoveMoneySheet
          title={t('budgetMove.addTitle', { name: open.goal.name })}
          ends={{ into: holds(open.goal) }}
          onClose={close}
        />
      ) : (
        <GoalSheet
          open
          goal={open.sheet === 'edit' ? open.goal : undefined}
          onClose={close}
        />
      )}
    </>
  );
}

const threeColumns: Record<GoalSpan['three'], string> = {
  third: 'cols3:col-span-2',
  half: 'cols3:col-span-3',
  full: 'cols3:col-span-6',
};

function GoalTile({
  goal,
  first,
  today,
  where,
  color,
  span,
  onOpen,
}: {
  goal: GoalView;
  first: boolean;
  today: LocalDate | undefined;
  where: string;
  color: SeriesColor;
  span: GoalSpan;
  onOpen: (sheet: 'edit' | 'add') => void;
}) {
  const queryClient = useQueryClient();
  const archive = useMutation({
    mutationFn: () => updateGoal(goal.id, { archived: true }),
    onSuccess: () => {
      for (const queryKey of poolQueryKeys)
        void queryClient.invalidateQueries({ queryKey });
    },
  });
  const money = (amount: GoalView['saved']) =>
    formatMoney(amount, 'symbol', locale);
  const chart =
    today === undefined || goal.reached ? null : goalChart(goal, today, locale);
  const target = money(goal.target);
  return (
    <Tile
      title={goal.name}
      named
      primary={first}
      className={cn(
        span.two === 'full' && 'cols2:col-span-2',
        threeColumns[span.three],
      )}
      actions={
        <>
          <Button
            icon={IconAddLine}
            aria-label={t('budgetGoalsIous.goals.addMoneyTo', {
              name: goal.name,
            })}
            onPress={() => {
              onOpen('add');
            }}
          >
            {t('budgetGoalsIous.goals.addMoney')}
          </Button>
          <MenuButton
            variant="icon"
            icon={IconMore2Line}
            label={t('budgetGoalsIous.goals.actionsOf', { name: goal.name })}
            title={goal.name}
          >
            <MenuItem
              id="edit"
              label={t('budgetGoalsIous.goals.edit')}
              onAction={() => {
                onOpen('edit');
              }}
            />
            <MenuItem
              id="archive"
              label={t('budgetGoalsIous.goals.archive')}
              onAction={() => {
                archive.mutate();
              }}
            />
          </MenuButton>
        </>
      }
      bodyClassName="flex flex-col gap-1"
    >
      <Figure
        text={money(goal.saved).replace('-', '−')}
        className={goal.reached ? 'text-positive' : ''}
      />
      <Bar
        value={barFraction(goal.saved.amountMinor, goal.target.amountMinor)}
        label={t('budgetGoalsIous.goals.progress', { name: goal.name })}
        fillClassName={goal.reached ? 'bg-positive' : 'bg-text'}
        className="my-1"
      />
      {/* These wrap: an amount is never cut. */}
      <p>
        {t('budgetGoalsIous.goals.savedOf', {
          target,
          percent: progressText(goal.progressBp),
        })}
        <span className="text-text-muted">
          {' · '}
          {goal.reached
            ? t('budgetGoalsIous.goals.reached')
            : t('budgetGoalsIous.goals.toGo', {
                amount: money(goal.remaining),
              })}
        </span>
      </p>
      <p className={cn('text-text-muted', chart !== null && 'mb-6')}>
        {[
          where,
          goal.targetOn === null
            ? t('budgetGoalsIous.goals.noDate')
            : t('budgetGoalsIous.goals.by', {
                date: formatTerminalMonth(goal.targetOn),
              }),
          ...(goal.monthlyNeeded === null
            ? []
            : [
                t('budgetGoalsIous.goals.perMonth', {
                  amount: money(goal.monthlyNeeded),
                }),
              ]),
        ].join(' · ')}
      </p>
      {goal.missingRates.length > 0 ? (
        <p className="font-ui text-text-muted">
          {t('budgetGoalsIous.goals.missingRates', {
            currency: goal.target.currency,
          })}
        </p>
      ) : null}
      <FormMessage
        message={archive.isError ? errorMessage(archive.error) : null}
      />
      {chart === null || goal.targetOn === null ? null : (
        <Chart
          label={t('budgetGoalsIous.goals.chart.summary', {
            name: goal.name,
            saved: money(goal.saved),
            target,
            date: formatDay(goal.targetOn, locale),
          })}
          series={[
            {
              id: 'goal',
              label: goal.name,
              color,
              points: chart.points,
              area: true,
              endLabel: target,
              hoverLabels: [
                `${t('budgetGoalsIous.goals.chart.today')} · ${money(goal.saved)}`,
                `${formatTerminalDate(goal.targetOn, locale)} · ${target}`,
              ],
            },
          ]}
          yTicks={chart.yTicks}
          xTicks={chart.xTicks}
          // Never a wall: at most 16 cubes, however much room there is.
          plotClassName="h-18 medium:h-24 wide:h-32 @min-[1400px]/frame:h-32"
          table={{
            caption: t('budgetGoalsIous.goals.chart.caption', {
              name: goal.name,
            }),
            headers: [
              t('budgetGoalsIous.goals.chart.day'),
              t('budgetGoalsIous.goals.chart.value'),
            ],
            rows: [
              [t('budgetGoalsIous.goals.chart.today'), money(goal.saved)],
              [formatDay(goal.targetOn, locale), target],
            ],
          }}
        />
      )}
    </Tile>
  );
}

/** "mar 2027": a target month, lower case. */
function formatTerminalMonth(date: LocalDate): string {
  return new Intl.DateTimeFormat(locale, {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
    .format(new Date(`${date}T00:00:00Z`))
    .toLowerCase();
}
