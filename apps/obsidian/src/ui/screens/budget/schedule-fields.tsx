import { useQuery } from '@tanstack/react-query';
import type { BillView, LocalDate } from '@allotr/shared';
import { ChoiceField, TextField } from '@/components/form-fields';
import {
  formatDateWithYear,
  weekdayName,
} from '@/features/settings/schedule-words';
import { billPreviewOptions } from '@/lib/settings';
import { t } from '@/messages/t';
import {
  comingDays,
  dayChoices,
  REPEATS,
  toSchedule,
  type Repeat,
  type ScheduleDraft,
} from './bill-form-model.ts';
import type { DatePreset } from './date-presets.ts';
import { BesideField, DateChoice, FieldPair } from './form-parts.tsx';

const REPEAT_IDS: readonly Repeat[] = [
  ...(Object.keys(REPEATS) as (keyof typeof REPEATS)[]),
  'custom',
];
const UNITS = ['week', 'month', 'year'] as const;

// The days offered before a date has to be typed, each by its name.
function datePresets(
  today: LocalDate,
  nextDueOn: LocalDate | null,
): DatePreset[] {
  const days = comingDays(today);
  const coming = days.map((date, at) => ({
    id: date,
    label:
      date === nextDueOn
        ? t('billForm.dateCurrent')
        : at === 0
          ? t('billForm.dateToday')
          : at === 1
            ? t('billForm.dateTomorrow')
            : weekdayName(date),
    date,
  }));
  return nextDueOn === null || days.includes(nextDueOn)
    ? coming
    : [
        { id: nextDueOn, label: t('billForm.dateCurrent'), date: nextDueOn },
        ...coming,
      ];
}

/**
 * How often a bill repeats and its first or next due date, with the due date
 * saving would give.
 */
export function ScheduleFields({
  draft,
  onChange,
  today,
  bill,
  changed,
  everyError,
  dateError,
}: {
  draft: ScheduleDraft;
  onChange: (patch: Partial<ScheduleDraft>) => void;
  today: LocalDate | undefined;
  bill: BillView | undefined;
  /** The schedule differs from the saved one, or the bill is new. */
  changed: boolean;
  everyError: string | undefined;
  dateError: string | undefined;
}) {
  const schedule = toSchedule(draft);
  const preview = useQuery({
    ...billPreviewOptions({
      ...(bill === undefined ? {} : { billId: bill.id }),
      // Unused while the draft cannot be read.
      schedule: schedule.ok
        ? schedule.schedule
        : { unit: 'month', every: 1, first: today ?? ('' as LocalDate) },
    }),
    enabled: changed && schedule.ok,
  });
  const next = changed
    ? schedule.ok
      ? preview.data?.nextDueOn
      : null
    : bill?.nextDueOn;
  const days = dayChoices(draft);
  const fallbackDay = days[0] ?? 1;
  return (
    <>
      <ChoiceField
        label={t('billForm.repeats')}
        value={draft.repeat}
        choices={REPEAT_IDS.map((id) => ({
          id,
          label: t(`billForm.repeat.${id}`),
        }))}
        placeholder=""
        onChange={(id) => {
          onChange({ repeat: id as Repeat });
        }}
      />
      {draft.repeat === 'custom' ? (
        <FieldPair>
          <TextField
            label={t('billForm.every')}
            value={draft.every}
            inputMode="numeric"
            onChange={(every) => {
              onChange({ every });
            }}
            error={everyError}
          />
          <BesideField>
            <ChoiceField
              label={t('billForm.unit')}
              value={draft.unit}
              choices={UNITS.map((id) => ({
                id,
                label: t(`billForm.units.${id}`),
              }))}
              placeholder=""
              onChange={(id) => {
                onChange({ unit: id as (typeof UNITS)[number] });
              }}
            />
          </BesideField>
        </FieldPair>
      ) : null}
      {today === undefined ? null : (
        <DateChoice
          label={
            bill === undefined ? t('billForm.firstDue') : t('billForm.nextDue')
          }
          value={draft.first}
          presets={datePresets(today, bill?.nextDueOn ?? null)}
          typing={draft.typing}
          error={dateError}
          onChange={(first, typing) => {
            // Another date names its own day of the month.
            onChange({
              first,
              typing,
              ...(first === draft.first ? {} : { day: null }),
            });
          }}
        />
      )}
      {days.length === 0 ? null : (
        <>
          <ChoiceField
            label={t('billForm.dueDay')}
            value={String(
              draft.day !== null && days.includes(draft.day)
                ? draft.day
                : fallbackDay,
            )}
            choices={days.map((day) => ({
              id: String(day),
              label: t('billForm.dueDayValue', { day }),
            }))}
            placeholder=""
            onChange={(day) => {
              onChange({ day: Number(day) });
            }}
          />
          <p className="font-ui text-text-muted">{t('billForm.shortMonths')}</p>
        </>
      )}
      <div role="status" className="font-ui text-text-muted">
        {next == null || today === undefined ? null : (
          <p>
            {t('billForm.preview', {
              date: formatDateWithYear(next, today),
            })}
          </p>
        )}
        {bill !== undefined && changed ? (
          <p>{t('billForm.keepsOpen')}</p>
        ) : null}
      </div>
    </>
  );
}
