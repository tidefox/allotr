import { amountTrack } from '@/components/row-columns';
import { useQuery } from '@tanstack/react-query';
import { Amount } from '@/components/amount';
import { SkeletonTile } from '@/components/bars';
import { Button, Tag } from '@/components/buttons';
import { Grid, Stack, Tile } from '@/components/layout';
import { Row } from '@/components/row';
import { EmptyState } from '@/components/states';
import { ChartLegend } from '@/charts/chart';
import { Columns } from '@/charts/columns';
import { cyclesQuery } from '@/lib/ledger';
import { t } from '@/messages/t';
import {
  cycleRows,
  recentCycles,
  savedColumns,
  spentColumns,
} from './cycles-model.ts';

const locale = 'en';

// Cycle, spent, saved, rate and a note; phones drop the note.
const columns = [
  { width: 'minmax(0,1fr)' },
  { width: amountTrack(11), at: { compact: amountTrack(10) } },
  { width: amountTrack(10), at: { compact: amountTrack(9) } },
  { width: amountTrack(7) },
  { width: '6ch', from: 'medium' },
] as const;

function Failed({ retry }: { retry: () => void }) {
  return (
    <div role="alert" className="flex items-center gap-2 py-2">
      <span className="text-negative">{t('reportsPlan.loadFailed')}</span>
      <Button onPress={retry}>{t('reportsPlan.retry')}</Button>
    </div>
  );
}

// Cycles (docs/ui.md §6): what each cycle spent and saved, then the table of
// them. Every figure is the cycle snapshot the server sent. There is no
// period menu here: the tab compares recent cycles, and `/v1/cycles` takes
// no range.
export function CyclesTab() {
  const cycles = useQuery(cyclesQuery);
  const list = cycles.data?.cycles;
  if (cycles.isError) {
    return (
      <Stack className="min-h-full">
        <Tile title={t('reportsPlan.cycles.table.title')}>
          <Failed
            retry={() => {
              void cycles.refetch();
            }}
          />
        </Tile>
      </Stack>
    );
  }
  if (list === undefined) {
    return (
      <Stack className="min-h-full">
        <Grid columns={2}>
          <SkeletonTile />
          <SkeletonTile />
        </Grid>
        <SkeletonTile span="full" rows={5} />
      </Stack>
    );
  }
  if (list.length === 0) {
    return (
      <Stack className="min-h-full">
        <Tile title={t('reportsPlan.cycles.table.title')}>
          <EmptyState
            title={t('reportsPlan.cycles.emptyTitle')}
            hint={t('reportsPlan.cycles.emptyHint')}
          />
        </Tile>
      </Stack>
    );
  }
  const recent = recentCycles(list);
  const closed = list.filter((c) => c.closedOn !== null).length;
  const running =
    closed === list.length ? null : (
      <ChartLegend
        items={[
          {
            label: t('reportsPlan.cycles.thisCycle'),
            mark: 'line',
            color: 'bg-primary',
          },
        ]}
      />
    );
  return (
    <Stack className="min-h-full">
      <Grid columns={2} className="flex-none">
        <Tile
          title={t('reportsPlan.cycles.spent.title')}
          bodyClassName="flex flex-col"
        >
          <Columns
            height={120}
            label={t('reportsPlan.cycles.spent.summary')}
            data={spentColumns(recent, locale)}
          />
          {running}
        </Tile>
        <Tile
          title={t('reportsPlan.cycles.saved.title')}
          bodyClassName="flex flex-col"
        >
          <Columns
            height={120}
            label={t('reportsPlan.cycles.saved.summary')}
            data={savedColumns(recent, locale)}
          />
          {running}
        </Tile>
      </Grid>
      <Tile
        title={t('reportsPlan.cycles.table.title')}
        subtitle={t('reportsPlan.cycles.closed', { count: closed })}
        bodyClassName="px-0 pb-0"
      >
        <Row
          className="text-text-muted [&>.row-grid]:min-h-6"
          columns={columns}
          cells={[
            t('reportsPlan.cycles.table.cycle'),
            <span key="s" className="block text-right">
              {t('reportsPlan.cycles.table.spent')}
            </span>,
            <span key="v" className="block text-right">
              {t('reportsPlan.cycles.table.saved')}
            </span>,
            <span key="r" className="block text-right">
              {t('reportsPlan.cycles.table.rate')}
            </span>,
            null,
          ]}
        />
        {cycleRows(list, locale).map((row) => (
          <Row
            key={row.key}
            columns={columns}
            cells={[
              <span key="l" className="font-sans">
                {row.label}
              </span>,
              <span key="s" className="block text-right">
                <Amount amount={row.spent} />
              </span>,
              <span key="v" className="block text-right text-positive">
                <Amount amount={row.saved} />
              </span>,
              <span key="r" className="num block text-right">
                {row.rate ?? t('reportsPlan.rate.none')}
              </span>,
              row.amended ? (
                <Tag key="a" tone="warning">
                  {t('reportsPlan.cycles.table.amended')}
                </Tag>
              ) : null,
            ]}
          />
        ))}
      </Tile>
    </Stack>
  );
}
