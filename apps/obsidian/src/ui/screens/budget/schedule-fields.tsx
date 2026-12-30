import { useQuery } from '@tanstack/react-query';
import type {
  BillScheduleInput,
  BillScheduleView,
  LocalDate,
} from '@allotr/shared';
import { ChoiceField, TextField } from '@/components/form-fields';
import {
  formatDateWithYear,
  weekdayName,
} from '@/features/settings/schedule-words';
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

/** What is saved, when editing: a bill's or a repeating entry's. */
export type SavedSchedule = Readonly<{
  schedule: BillScheduleView;
  nextDueOn: LocalDate | null;
}>;

/**
 * How often it repeats and its first or next due date, with the due date
 * saving would give.
 */
export function ScheduleFields({
  draft,
  onChange,
  today,
  saved,
  previewOf,
  preview: ask,
  changed,
  everyError,
  dateError,
}: {
  draft: ScheduleDraft;
  onChange: (patch: Partial<ScheduleDraft>) => void;
  today: LocalDate | undefined;
  saved: SavedSchedule | undefined;
  /** What the preview is of, for the query cache. */
  previewOf: readonly unknown[];
  /** Asks the server what a schedule would give. */
  preview: (
    schedule: BillScheduleInput,
  ) => Promise<{ nextDueOn: LocalDate | null }>;
  /** The schedule differs from the saved one, or it is new. */
  changed: boolean;
  everyError: string | undefined;
  dateError: string | undefined;
}) {
  const schedule = toSchedule(draft);
  // Unused while the draft cannot be read.
  const asked: BillScheduleInput = schedule.ok
    ? schedule.schedule
    : { unit: 'month', every: 1, first: today ?? ('' as LocalDate) };
  const preview = useQuery({
    queryKey: [...previewOf, asked],
    queryFn: () => ask(asked),
    enabled: changed && schedule.ok,
  });
  const next = changed
    ? schedule.ok
      ? preview.data?.nextDueOn
      : null
    : saved?.nextDueOn;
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
            saved === undefined ? t('billForm.firstDue') : t('billForm.nextDue')
          }
          value={draft.first}
          presets={datePresets(today, saved?.nextDueOn ?? null)}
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
        {saved !== undefined && changed ? (
          <p>{t('billForm.keepsOpen')}</p>
        ) : null}
      </div>
    </>
  );
}
