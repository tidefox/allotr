import { ButtonLink } from '@/components/button-link';
import { queryOptions, useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import type { AccountView, Money, PoolView } from '@allotr/shared';
import { Amount } from '@/components/amount';
import { Bar, SkeletonTile, seriesText } from '@/components/bars';
import { Button, Tag } from '@/components/buttons';
import { Fact, Facts, SectionHead } from '@/components/facts';
import { Tile } from '@/components/layout';
import { MenuButton, MenuItem } from '@/components/menu';
import { PixelAmount } from '@/components/pixels';
import { Row } from '@/components/row';
import { chars, amountTrack, type RowColumn } from '@/components/row-columns';
import { CategoryIcon } from '@/components/states';
import { Chart } from '@/charts/chart';
import { formatDay, formatTerminalDate } from '@/features/today/format';
import { ledgerRows } from '@/features/ledger/rows';
import { IconMoneyDollarCircleLine, IconMore2Line } from '@/generated/icons';
import { call } from '@/lib/api';
import { poolsQuery } from '@/lib/budgets';
import { seriesNumber } from '@/lib/category-style';
import { endpoints } from '@/lib/endpoints';
import { formatMoney } from '@/lib/format-money';
import {
  accountHistoryQuery,
  allAccountsQuery,
  allCategoriesQuery,
} from '@/lib/ledger';
import { cn } from '@/lib/utils';
import { rowTexts } from '@/features/ledger/format';
import { t } from '@/messages/t';
import { barFraction } from '@/shell/summary-math';
import {
  AccountIcon,
  lineColour,
  Mark,
  type RowAction,
} from '../account-list.tsx';
import { accountColour } from '../accounts-model.ts';
import { historyChart } from './detail-model.ts';

const locale = 'en';
const DAYS = 30;
const RECENT = 5;

// The mockup's recent row: date, category icon, payee or note, amount.
const recentColumns: readonly RowColumn[] = [
  { width: chars(7) },
  { width: 'calc(var(--u) * 2)' },
  { width: 'minmax(0, 1fr)' },
  { width: amountTrack(9) },
];

function recentQuery(accountId: string) {
  return queryOptions({
    // Under ['transactions'], so any new entry refreshes it.
    queryKey: ['transactions', 'account-recent', accountId],
    queryFn: () =>
      call(endpoints.transactions, {
        query: { accountId, undone: 'hide', limit: RECENT },
      }),
  });
}

/** The `account` tile beside the list, or a plain region in a sheet. */
function DetailFrame({
  bare,
  children,
}: {
  bare: boolean;
  children: ReactNode;
}) {
  if (bare) {
    return (
      <section aria-label={t('accountDetail.title')} className="px-pad py-2">
        {children}
      </section>
    );
  }
  return (
    <Tile
      title={t('accountDetail.title')}
      className="h-full"
      bodyClassName="flex flex-col"
      scroll={t('accountDetail.scroll')}
    >
      {children}
    </Tile>
  );
}

/**
 * One account in full (docs/ui.md §6): name and balance, its history, where
 * it sits, its latest entries, then reconcile, transfer, edit and more. The
 * accounts screen renders it in the pane (≥ 1000 px) or bare in a sheet,
 * owns the selection and opens the action sheets.
 */
export function AccountDetail({
  accountId,
  bare = false,
  onAction,
}: {
  accountId: string;
  bare?: boolean;
  onAction: (action: RowAction, account: AccountView) => void;
}) {
  const accounts = useQuery(allAccountsQuery);
  const pools = useQuery(poolsQuery);

  if (accounts.isError) {
    return (
      <DetailFrame bare={bare}>
        <div role="alert" className="flex flex-col items-start gap-2 py-3">
          <p>{t('accountDetail.failed')}</p>
          <Button
            onPress={() => {
              void accounts.refetch();
            }}
          >
            {t('accountDetail.retry')}
          </Button>
        </div>
      </DetailFrame>
    );
  }
  const account = accounts.data?.accounts.find((a) => a.id === accountId);
  if (accounts.data === undefined) return <SkeletonTile />;
  if (account === undefined) {
    return (
      <DetailFrame bare={bare}>
        <p role="alert" className="py-3">
          {t('accountDetail.failed')}
        </p>
      </DetailFrame>
    );
  }

  const list = pools.data?.pools ?? [];
  const pool = list.find((p) => p.id === account.poolId);
  const colour = accountColour(account, list);
  return (
    <DetailFrame bare={bare}>
      <h3 className="mb-1 flex items-start gap-2 font-ui text-big">
        <AccountIcon
          account={account}
          className={cn(
            'mt-1 size-4 shrink-0',
            colour === null
              ? 'text-text-muted'
              : colour === 'negative'
                ? 'text-negative'
                : seriesText[colour],
          )}
        />
        <span className="min-w-0 wrap-anywhere">{account.name}</span>
        {account.archived ? (
          <Tag className="mt-1 text-base">
            {t('accountDetail.tags.archived')}
          </Tag>
        ) : null}
      </h3>
      <PixelAmount
        amount={account.balance}
        locale={locale}
        // The comma hangs one cube below the figures.
        className={cn(
          'mb-4',
          account.balance.amountMinor < 0 && 'text-negative',
        )}
      />

      {account.creditLimit === null ||
      account.creditAvailable === null ? null : (
        <CreditLine
          limit={account.creditLimit}
          available={account.creditAvailable}
        />
      )}

      <History account={account} colour={colour} />

      {account.archived ? null : (
        <div className="flex flex-wrap items-center gap-1">
          <Button
            onPress={() => {
              onAction('reconcile', account);
            }}
          >
            {t('accountDetail.actions.reconcile')}
          </Button>
          <Button
            onPress={() => {
              onAction('transfer', account);
            }}
          >
            {t('accountDetail.actions.transfer')}
          </Button>
          <Button
            onPress={() => {
              onAction('rename', account);
            }}
          >
            {t('accountDetail.actions.edit')}
          </Button>
          <MenuButton
            variant="icon"
            icon={IconMore2Line}
            label={t('accountDetail.actions.more', { name: account.name })}
            title={account.name}
          >
            <MenuItem
              id="move"
              label={t('accountDetail.actions.move')}
              onAction={() => {
                onAction('move', account);
              }}
            />
            <MenuItem
              id="archive"
              label={t('accountDetail.actions.archive')}
              onAction={() => {
                onAction('archive', account);
              }}
            />
          </MenuButton>
        </div>
      )}

      <Facts>
        <Fact label={t('accountDetail.fields.pool')}>
          {poolText(account, pool)}
        </Fact>
        <Fact label={t('accountDetail.fields.type')}>
          {t('accountDetail.typeLine', {
            kind: account.subtype ?? t(`accountDetail.kinds.${account.kind}`),
            currency: account.currency,
          })}
        </Fact>
        {account.creditLimit === null ? null : (
          <Fact label={t('accountDetail.fields.limit')}>
            <Amount amount={account.creditLimit} locale={locale} />
          </Fact>
        )}
        {account.minPayment === null ? null : (
          <Fact label={t('accountDetail.fields.minPayment')}>
            <Amount amount={account.minPayment} locale={locale} />
          </Fact>
        )}
        {account.nextDueOn === null ? null : (
          <Fact label={t('accountDetail.fields.due')} figure>
            {formatTerminalDate(account.nextDueOn, locale)}
          </Fact>
        )}
        <Fact label={t('accountDetail.fields.reconciled')} figure>
          {account.lastReconciledOn === null ? (
            t('accounts.neverReconciled')
          ) : (
            <>
              {account.reconcileDue ? <Mark tone="warning" /> : null}{' '}
              {t(
                account.reconcileDue
                  ? 'accountDetail.reconciledDue'
                  : 'accountDetail.reconciledUpToDate',
                { date: formatTerminalDate(account.lastReconciledOn, locale) },
              )}
            </>
          )}
        </Fact>
      </Facts>

      <Recent accountId={account.id} />
    </DetailFrame>
  );
}

/**
 * What is free of a card's limit, as the server worked it out (limit plus
 * balance, so negative past the limit), under a "left of" bar. The bar only
 * sizes the ratio of the two server figures.
 */
function CreditLine({ limit, available }: { limit: Money; available: Money }) {
  return (
    <div className="mt-2">
      <Bar
        value={barFraction(available.amountMinor, limit.amountMinor)}
        fillClassName="bg-positive"
        label={t('accountDetail.credit.bar')}
      />
      <p className="num truncate pt-0.5 text-text-muted">
        {t('accountDetail.credit.free', {
          free: formatMoney(available, 'symbol', locale),
          limit: formatMoney(limit, 'symbol', locale),
        })}
      </p>
    </div>
  );
}

/** `Budget · counts toward daily`, `Savings · off-budget` or `credit`. */
function poolText(account: AccountView, pool: PoolView | undefined): string {
  if (account.kind === 'liability') return t('accountDetail.creditPool');
  if (pool === undefined) return '…';
  return t(pool.counts ? 'accountDetail.poolCounts' : 'accountDetail.poolOff', {
    pool: pool.name,
  });
}

function History({
  account,
  colour,
}: {
  account: AccountView;
  colour: ReturnType<typeof accountColour>;
}) {
  const history = useQuery(accountHistoryQuery(account.id, DAYS));
  const name = account.name;
  if (history.isError)
    return (
      <p role="alert" className="my-2.5 text-negative">
        {t('accountDetail.history.failed')}
      </p>
    );
  const points = history.data?.points;
  if (points === undefined) return <SkeletonTile />;
  const first = points[0];
  const last = points[points.length - 1];
  if (first === undefined || last === undefined)
    return (
      <p className="my-2.5 text-text-muted">
        {t('accountDetail.history.empty')}
      </p>
    );
  const chart = historyChart(points, locale);
  return (
    <div className="my-2">
      <Chart
        label={t('accountDetail.history.summary', {
          name,
          days: DAYS,
          start: formatMoney(first.balance, 'symbol', locale),
          end: formatMoney(last.balance, 'symbol', locale),
        })}
        series={[
          {
            id: 'balance',
            label: t('accountDetail.history.balance'),
            color: lineColour(account.balance, colour),
            points: chart.points,
            area: true,
            marker: false,
            hoverLabels: points.map(
              (p) =>
                `${formatTerminalDate(p.date, locale)} · ${formatMoney(p.balance, 'symbol', locale)}`,
            ),
          },
        ]}
        yTicks={chart.yTicks}
        xTicks={chart.xTicks}
        height={72}
        className="px-0 py-0"
        table={{
          caption: t('accountDetail.history.caption'),
          headers: [
            t('accountDetail.history.day'),
            t('accountDetail.history.balance'),
          ],
          rows: points.map((p) => [
            formatDay(p.date, locale),
            formatMoney(p.balance, 'symbol', locale),
          ]),
        }}
      />
    </div>
  );
}

/** The latest entries touching the account; each opens in Transactions. */
function Recent({ accountId }: { accountId: string }) {
  const navigate = useNavigate();
  const entries = useQuery(recentQuery(accountId));
  const accounts = useQuery(allAccountsQuery);
  const categories = useQuery(allCategoriesQuery);

  const body = () => {
    if (entries.isError)
      return (
        <p role="alert" className="px-pad text-negative">
          {t('accountDetail.recent.failed')}
        </p>
      );
    if (
      entries.data === undefined ||
      accounts.data === undefined ||
      categories.data === undefined
    )
      return null;
    const rows = ledgerRows(
      entries.data.transactions,
      accounts.data.accounts,
      categories.data.categories,
    );
    if (rows.length === 0)
      return (
        <p className="flex min-h-row items-center px-pad text-text-muted">
          {t('accountDetail.recent.empty')}
        </p>
      );
    return rows.map((row) => {
      const { title, detail } = rowTexts(
        row,
        row.title ?? t(`ledger.kinds.${row.kind}`),
      );
      const colour =
        row.style === null ? undefined : seriesNumber(row.style.colour);
      return (
        <Row
          key={row.id}
          columns={recentColumns}
          onPress={() => {
            void navigate({ to: '/transactions', search: { entry: row.id } });
          }}
          cells={[
            <span key="day" className="text-text-muted">
              {formatTerminalDate(row.occurredOn, locale)}
            </span>,
            row.style?.icon == null ? (
              <IconMoneyDollarCircleLine
                key="icon"
                aria-hidden="true"
                className="block size-4 text-text-muted"
              />
            ) : (
              <CategoryIcon
                key="icon"
                name={row.style.icon}
                {...(colour === undefined ? {} : { color: colour })}
              />
            ),
            <span key="title" className="font-ui">
              {title}
              {detail === null ? null : (
                <span className="text-text-muted"> {detail}</span>
              )}
            </span>,
            row.amount === null ? null : (
              <span key="amount" className="block text-right">
                <Amount
                  amount={row.amount}
                  kind={
                    row.moves
                      ? 'transfer'
                      : row.amount.amountMinor < 0
                        ? 'expense'
                        : 'income'
                  }
                  locale={locale}
                />
              </span>
            ),
          ]}
        />
      );
    });
  };

  return (
    <section
      aria-label={t('accountDetail.recent.title')}
      className="-mx-pad flex flex-col"
    >
      <SectionHead title={t('accountDetail.recent.title')}>
        <ButtonLink
          to="/transactions"
          search={{ accounts: [accountId], period: 'all' }}
          kind="bare"
        >
          {t('accountDetail.recent.all')}
        </ButtonLink>
      </SectionHead>
      {body()}
    </section>
  );
}
