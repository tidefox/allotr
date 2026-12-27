import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import {
  entryTimesSchema,
  formatMoneyInput,
  type LedgerSettingsView,
} from '@allotr/shared';
import { SkeletonTile } from '@/components/bars';
import { Tile } from '@/components/layout';
import {
  payKind,
  percentText,
  toPayYourselfFirst,
  type PayKind,
} from '@/features/settings/plan-draft.ts';
import { formatMoney } from '@/lib/format-money';
import { ledgerSettingsQuery } from '@/lib/ledger';
import { t } from '@/messages/t';
import {
  ChoiceField,
  TextField,
} from '@/screens/transactions/detail/fields.tsx';
import { parseWhole } from './policies-model.ts';
import {
  ChoiceRow,
  EditSheet,
  Failed,
  FormRow,
  Panes,
  RowGroup,
  SaveError,
  useSaveSettings,
  useSheet,
} from './setting-parts.tsx';
import { TagsTile } from './tags-tile.tsx';

// Settings, policies (docs/ui.md §6): the rules around the plan (payday
// savings line, emergency fund, IOU write-off), what entries ask for, how
// Reports summarises, and tags. Every value row opens a menu or a sheet.
export function PoliciesTab() {
  const settings = useQuery(ledgerSettingsQuery);
  return (
    <Panes>
      {settings.data === undefined ? (
        settings.isError ? (
          <Tile title={t('settingsPolicies.title')}>
            <Failed
              retry={() => {
                void settings.refetch();
              }}
            />
          </Tile>
        ) : (
          <SkeletonTile rows={6} />
        )
      ) : (
        <Tile
          title={t('settingsPolicies.title')}
          primary
          bodyClassName="px-0 pb-0"
        >
          <RowGroup>
            <PlanRows settings={settings.data} />
          </RowGroup>
          <RowGroup>
            <EntriesRows settings={settings.data} />
          </RowGroup>
          <RowGroup>
            <ReportsRows settings={settings.data} />
          </RowGroup>
        </Tile>
      )}
      <TagsTile />
    </Panes>
  );
}

type PlanSheet = 'pay' | 'months' | 'writeOff';

function PlanRows({ settings }: { settings: LedgerSettingsView }) {
  const [sheet, open, close] = useSheet<PlanSheet>();
  const pay = settings.payYourselfFirst;
  const paySummary =
    pay === null
      ? t('settingsPolicies.payday.summary.none')
      : pay.kind === 'fixed'
        ? t('settingsPolicies.payday.summary.fixed', {
            amount: formatMoney(pay.amount),
          })
        : t('settingsPolicies.payday.summary.percent', {
            percent: percentText(pay.basisPoints),
          });
  return (
    <>
      <FormRow
        label={t('settingsPolicies.payday.payFirst')}
        value={paySummary}
        onOpen={() => {
          open('pay');
        }}
      />
      <FormRow
        label={t('settingsPolicies.payday.months')}
        value={t('settingsPolicies.payday.monthsValue', {
          count: settings.emergencyMonths,
        })}
        onOpen={() => {
          open('months');
        }}
      />
      <FormRow
        label={t('settingsPolicies.payday.writeOff')}
        value={t('settingsPolicies.payday.writeOffValue', {
          count: settings.iouWriteOffAfterDays,
        })}
        onOpen={() => {
          open('writeOff');
        }}
      />
      {sheet === 'pay' ? (
        <PaySheet settings={settings} onClose={close} />
      ) : null}
      {sheet === 'months' ? (
        <NumberSheet
          title={t('settingsPolicies.payday.monthsTitle')}
          label={t('settingsPolicies.payday.monthsLabel')}
          hint={t('settingsPolicies.payday.monthsHint')}
          invalid={t('settingsPolicies.payday.monthsInvalid')}
          initial={settings.emergencyMonths}
          min={1}
          max={24}
          field="emergencyMonths"
          onClose={close}
        />
      ) : null}
      {sheet === 'writeOff' ? (
        <NumberSheet
          title={t('settingsPolicies.payday.writeOffTitle')}
          label={t('settingsPolicies.payday.writeOffLabel')}
          hint={t('settingsPolicies.payday.writeOffHint')}
          invalid={t('settingsPolicies.payday.writeOffInvalid')}
          initial={settings.iouWriteOffAfterDays}
          min={1}
          max={3650}
          field="iouWriteOffAfterDays"
          onClose={close}
        />
      ) : null}
    </>
  );
}

function NumberSheet({
  title,
  label,
  hint,
  invalid,
  initial,
  min,
  max,
  field,
  onClose,
}: {
  title: string;
  label: string;
  hint: string;
  invalid: string;
  initial: number;
  min: number;
  max: number;
  field: 'emergencyMonths' | 'iouWriteOffAfterDays';
  onClose: () => void;
}) {
  const save = useSaveSettings();
  const [text, setText] = useState(String(initial));
  const [bad, setBad] = useState(false);
  return (
    <EditSheet
      title={title}
      onClose={onClose}
      pending={save.isPending}
      error={save.error}
      onSubmit={() => {
        const value = parseWhole(text, min, max);
        if (value === null) {
          setBad(true);
          return;
        }
        setBad(false);
        if (value === initial) {
          onClose();
          return;
        }
        save.mutate({ [field]: value }, { onSuccess: onClose });
      }}
    >
      <TextField
        label={label}
        value={text}
        inputMode="numeric"
        error={bad ? invalid : undefined}
        onChange={(value) => {
          setText(value);
          setBad(false);
          if (save.isError) save.reset();
        }}
        autoFocus
      />
      <p className="font-ui text-text-muted">{hint}</p>
    </EditSheet>
  );
}

function initialPayText(settings: LedgerSettingsView): string {
  const pay = settings.payYourselfFirst;
  if (pay === null) return '';
  return pay.kind === 'percent'
    ? percentText(pay.basisPoints)
    : formatMoneyInput(pay.amount, settings.locale);
}

function PaySheet({
  settings,
  onClose,
}: {
  settings: LedgerSettingsView;
  onClose: () => void;
}) {
  const save = useSaveSettings();
  const [kind, setKind] = useState<PayKind>(payKind(settings.payYourselfFirst));
  const [text, setText] = useState(initialPayText(settings));
  const [bad, setBad] = useState(false);
  const kinds = ['none', 'fixed', 'percent'] as const;
  return (
    <EditSheet
      title={t('settingsPolicies.payday.payFirstTitle')}
      onClose={onClose}
      pending={save.isPending}
      error={save.error}
      onSubmit={() => {
        const payYourselfFirst = toPayYourselfFirst(
          kind,
          text,
          settings.defaultCurrency,
          settings.locale,
        );
        if (payYourselfFirst === 'invalid') {
          setBad(true);
          return;
        }
        setBad(false);
        save.mutate({ payYourselfFirst }, { onSuccess: onClose });
      }}
    >
      <ChoiceField
        label={t('settingsPolicies.payday.kind')}
        value={kind}
        choices={kinds.map((k) => ({
          id: k,
          label: t(`settingsPolicies.payday.kinds.${k}`),
        }))}
        placeholder={t('settingsPolicies.payday.kinds.none')}
        onChange={(id) => {
          setKind(kinds.find((k) => k === id) ?? 'none');
          setBad(false);
        }}
      />
      {kind === 'none' ? null : (
        <TextField
          label={
            kind === 'percent'
              ? t('settingsPolicies.payday.percent')
              : t('settingsPolicies.payday.fixed')
          }
          value={text}
          inputMode="decimal"
          error={bad ? t('settingsPolicies.payday.invalid') : undefined}
          onChange={(value) => {
            setText(value);
            setBad(false);
            if (save.isError) save.reset();
          }}
          autoFocus
        />
      )}
      <p className="font-ui text-text-muted">
        {t('settingsPolicies.payday.payFirstHint')}
      </p>
    </EditSheet>
  );
}

function EntriesRows({ settings }: { settings: LedgerSettingsView }) {
  const save = useSaveSettings();
  return (
    <>
      <ChoiceRow
        label={t('settingsPolicies.entries.times')}
        value={settings.entryTimes}
        choices={entryTimesSchema.options.map((o) => ({
          id: o,
          label: t(`settingsPolicies.entries.timesOptions.${o}`),
        }))}
        hint={t('settingsPolicies.entries.timesHint')}
        onChange={(id) => {
          const entryTimes = entryTimesSchema.options.find((o) => o === id);
          if (entryTimes !== undefined && entryTimes !== settings.entryTimes)
            save.mutate({ entryTimes });
        }}
      />
      <SaveError error={save.error} />
    </>
  );
}

function ReportsRows({ settings }: { settings: LedgerSettingsView }) {
  const save = useSaveSettings();
  const periods = ['cycle', 'month'] as const;
  const cards = ['top', 'all'] as const;
  return (
    <>
      <ChoiceRow
        label={t('settingsPolicies.reports.period')}
        value={settings.reportPeriod}
        choices={periods.map((p) => ({
          id: p,
          label: t(`settingsPolicies.reports.periods.${p}`),
        }))}
        hint={t('settingsPolicies.reports.periodHint')}
        onChange={(id) => {
          const reportPeriod = periods.find((p) => p === id);
          if (
            reportPeriod !== undefined &&
            reportPeriod !== settings.reportPeriod
          )
            save.mutate({ reportPeriod });
        }}
      />
      <ChoiceRow
        label={t('settingsPolicies.reports.cards')}
        value={settings.categoryCards}
        choices={cards.map((c) => ({
          id: c,
          label: t(`settingsPolicies.reports.cardsOptions.${c}`),
        }))}
        hint={t('settingsPolicies.reports.cardsHint')}
        onChange={(id) => {
          const categoryCards = cards.find((c) => c === id);
          if (
            categoryCards !== undefined &&
            categoryCards !== settings.categoryCards
          )
            save.mutate({ categoryCards });
        }}
      />
      <SaveError error={save.error} />
    </>
  );
}
