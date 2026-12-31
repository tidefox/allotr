import { chars } from '@/components/row-columns';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import type { IouDirectionView } from '@allotr/shared';
import { Amount } from '@/components/amount';
import { SkeletonTile } from '@/components/bars';
import { Button, inRowClass } from '@/components/buttons';
import { Split, Stack, Tile } from '@/components/layout';
import { OverlayScrollbar } from '@/components/overlay-scrollbar';
import { Row } from '@/components/row';
import type { RowColumn } from '@/components/row-columns';
import { useFrameWidth } from '@/components/use-frame-width';
import { IconAddLine, IconUserLine } from '@/generated/icons';
import { formatMoney, formatSigned } from '@/lib/format-money';
import { allIousQuery } from '@/lib/ious';
import { t } from '@/messages/t';
import { moneyTrack, textTrack } from './columns.ts';
import { dueText, PersonDetail } from './iou-detail.tsx';
import { IouSheet, type IouFlow } from './iou-sheets.tsx';
import {
  groupPeople,
  iouLines,
  type IouLine,
  type Person,
} from './ious-model.ts';
import { TabFailed } from './tab-failed.tsx';

const locale = 'en';

/** The day a line should be paid, empty when it has none. */
const statusOf = (line: IouLine) =>
  line.dueOn === null && line.daysOverdue === 0 ? '' : dueText(line);

// Budget · ious (docs/ui.md §6): who owes me, whom I owe, who is settled,
// and one person. Totals and every amount are the server's.
export function IousTab() {
  const ious = useQuery(allIousQuery);
  const wide = useFrameWidth() >= 1000;
  const [picked, setPicked] = useState<string | null>(null);
  const [flow, setFlow] = useState<IouFlow | null>(null);
  const list = ious.data?.ious;
  const view = useMemo(
    () =>
      list === undefined
        ? undefined
        : { lines: iouLines(list), people: groupPeople(list) },
    [list],
  );

  if (ious.isError) {
    return (
      <Stack className="min-h-full">
        <Tile title={t('budgetGoalsIous.ious.owedToYou')}>
          <TabFailed
            retry={() => {
              void ious.refetch();
            }}
          />
        </Tile>
      </Stack>
    );
  }
  if (ious.data === undefined || view === undefined) {
    return (
      <Split
        fill
        list={<SkeletonTile rows={4} />}
        detail={<SkeletonTile rows={4} />}
      />
    );
  }

  const { totals } = ious.data;
  const { lines, people } = view;
  const bothWays =
    totals.owedToMe.amountMinor > 0 && totals.owedByMe.amountMinor > 0;
  const settled = people.filter((person) => person.settled);
  // Beside the list one person is always open; a sheet opens on a tap.
  const first =
    lines.find((line) => line.direction === 'owed-to-me') ?? lines[0];
  const person =
    people.find((p) => p.key === picked) ??
    (wide
      ? (people.find((p) => p.key === first?.person) ?? people[0])
      : undefined);
  const open = (key: string) => {
    setPicked(key);
  };
  // Both lists share the tracks, so the columns run through the screen.
  const columns: readonly RowColumn[] = [
    { width: 'calc(var(--u) * 2)', from: 'medium' },
    { width: 'minmax(0, 1fr)' },
    { width: textTrack(lines.map(statusOf)) },
    { width: moneyTrack(lines.map((line) => line.amount)) },
    { width: chars(10) },
  ];
  const tileOf = (direction: IouDirectionView) => {
    const toMe = direction === 'owed-to-me';
    const own = lines.filter((line) => line.direction === direction);
    return (
      <Tile
        primary={toMe}
        title={
          toMe
            ? t('budgetGoalsIous.ious.owedToYou')
            : t('budgetGoalsIous.ious.youOwe')
        }
        subtitle={
          own.length === 0
            ? undefined
            : formatMoney(
                toMe ? totals.owedToMe : totals.owedByMe,
                'symbol',
                locale,
              )
        }
        bodyClassName="px-0"
        actions={
          <Button
            icon={IconAddLine}
            aria-label={
              toMe
                ? t('budgetGoalsIous.ious.lentLabel')
                : t('budgetGoalsIous.ious.borrowedLabel')
            }
            onPress={() => {
              setFlow({ kind: 'loan', direction });
            }}
          >
            {toMe
              ? t('budgetGoalsIous.ious.lent')
              : t('budgetGoalsIous.ious.borrowed')}
          </Button>
        }
      >
        {own.length === 0 ? (
          <p className="px-pad font-ui text-text-muted">
            {toMe
              ? t('budgetGoalsIous.ious.nobodyOwes')
              : t('budgetGoalsIous.ious.oweNobody')}
          </p>
        ) : (
          <ul>
            {own.map((line) => (
              <LineRow
                key={line.id}
                line={line}
                columns={columns}
                selected={wide && person?.key === line.person}
                onOpen={() => {
                  open(line.person);
                }}
                onSettle={() => {
                  setFlow({ kind: 'repay', iou: line.ious[0] });
                }}
              />
            ))}
          </ul>
        )}
        {toMe || !bothWays ? null : (
          <p className="mt-1 flex items-center justify-between gap-2 border-t-2 px-pad pt-1 text-text-muted">
            {t('budgetGoalsIous.ious.net')}
            <span className="font-semibold text-text">
              {formatSigned(totals.net, 'symbol', locale)}
            </span>
          </p>
        )}
        {!own.some((line) =>
          totals.missingRates.includes(line.currency),
        ) ? null : (
          <p className="px-pad font-ui text-text-muted">
            {t('budgetGoalsIous.ious.missingRates', {
              currencies: totals.missingRates.join(', '),
            })}
          </p>
        )}
      </Tile>
    );
  };
  const tiles = (
    <>
      {tileOf('owed-to-me')}
      {tileOf('owed-by-me')}
      {settled.length === 0 ? null : (
        <SettledTile
          people={settled}
          selected={wide ? person?.key : undefined}
          onOpen={open}
        />
      )}
    </>
  );
  const detail =
    person === undefined ? null : (
      <PersonDetail
        key={person.key}
        person={person}
        sheet={!wide}
        onClose={() => {
          setPicked(null);
        }}
        onFlow={setFlow}
      />
    );
  return (
    <>
      {wide && detail !== null ? (
        <Split
          fill
          list={
            <OverlayScrollbar
              label={t('budgetGoalsIous.ious.listScroll')}
              className="flex-1"
            >
              <Stack className="min-h-full">{tiles}</Stack>
            </OverlayScrollbar>
          }
          detail={detail}
        />
      ) : (
        <Stack className="min-h-full">{tiles}</Stack>
      )}
      {wide ? null : detail}
      <IouSheet
        flow={flow}
        onClose={() => {
          setFlow(null);
        }}
      />
    </>
  );
}

function LineRow({
  line,
  columns,
  selected,
  onOpen,
  onSettle,
}: {
  line: IouLine;
  columns: readonly RowColumn[];
  selected: boolean;
  onOpen: () => void;
  onSettle: () => void;
}) {
  const toMe = line.direction === 'owed-to-me';
  const action = toMe
    ? t('budgetGoalsIous.ious.gotIt')
    : t('budgetGoalsIous.ious.payBack');
  return (
    <li>
      <Row
        columns={columns}
        selected={selected}
        onRowClick={onOpen}
        cells={[
          <IconUserLine
            key="i"
            aria-hidden="true"
            className="size-4 text-text-muted"
          />,
          // The name opens the person for the keyboard, the row for a pointer.
          <button
            key="n"
            type="button"
            aria-pressed={selected}
            onClick={onOpen}
            className="block h-hit w-full truncate text-left font-ui"
          >
            {line.name}
            {line.ious.length === 1 ? null : (
              <span className="text-text-muted">
                {' '}
                {t('budgetGoalsIous.ious.open', { count: line.ious.length })}
              </span>
            )}
          </button>,
          <span
            key="d"
            className={
              line.daysOverdue > 0 ? 'text-negative' : 'text-text-muted'
            }
          >
            {statusOf(line)}
          </span>,
          <Amount
            key="a"
            amount={line.amount}
            className={
              toMe
                ? 'block text-right text-positive'
                : 'block text-right text-negative'
            }
          />,
          <span key="x" className="flex justify-end">
            <Button
              kind="plain"
              className={inRowClass}
              aria-label={t('budgetGoalsIous.ious.actionFor', {
                action,
                person: line.name,
              })}
              onPress={onSettle}
            >
              {action}
            </Button>
          </span>,
        ]}
      />
    </li>
  );
}

const settledColumns: readonly RowColumn[] = [
  { width: 'calc(var(--u) * 2)', from: 'medium' },
  { width: 'minmax(0, 1fr)' },
];

function SettledTile({
  people,
  selected,
  onOpen,
}: {
  people: readonly Person[];
  selected: string | undefined;
  onOpen: (key: string) => void;
}) {
  return (
    <Tile title={t('budgetGoalsIous.ious.settled')} bodyClassName="px-0">
      <ul>
        {people.map((person) => (
          <li key={person.key}>
            <Row
              columns={settledColumns}
              selected={selected === person.key}
              onPress={() => {
                onOpen(person.key);
              }}
              cells={[
                <IconUserLine
                  key="i"
                  aria-hidden="true"
                  className="size-4 text-text-muted"
                />,
                <span key="n" className="block text-left font-ui">
                  {person.name}
                </span>,
              ]}
            />
          </li>
        ))}
      </ul>
    </Tile>
  );
}
