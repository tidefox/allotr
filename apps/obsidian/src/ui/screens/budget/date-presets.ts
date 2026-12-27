import { addDays, nextDayOfMonth, type LocalDate } from '@allotr/shared';
import { t } from '@/messages/t';

// The dates a Budget sheet offers before one has to be typed. Day counting
// only, through the shared date module.

export type DatePreset = Readonly<{
  id: string;
  label: string;
  /** Null for "no date". */
  date: LocalDate | null;
}>;

/** The menu's last choice: any other date, typed. */
export const ON_A_DATE = 'typed';

/** The same day `months` later; a shorter month uses its last day. */
export function monthsLater(from: LocalDate, months: number): LocalDate {
  const day = Number(from.slice(8, 10));
  let date = from;
  for (let i = 0; i < months; i++) date = nextDayOfMonth(date, day);
  return date;
}

/** When an entry happened. */
export function entryDates(today: LocalDate): DatePreset[] {
  return [
    { id: 'today', label: t('budgetForms.dates.today'), date: today },
    {
      id: 'yesterday',
      label: t('budgetForms.dates.yesterday'),
      date: addDays(today, -1),
    },
  ];
}

/** When an IOU should be paid back. */
export function dueDates(today: LocalDate): DatePreset[] {
  return [
    { id: 'none', label: t('budgetForms.dates.none'), date: null },
    { id: 'week', label: t('budgetForms.dates.week'), date: addDays(today, 7) },
    {
      id: 'fortnight',
      label: t('budgetForms.dates.fortnight'),
      date: addDays(today, 14),
    },
    {
      id: 'month',
      label: t('budgetForms.dates.month'),
      date: monthsLater(today, 1),
    },
  ];
}

/** When a goal should be reached. */
export function goalDates(today: LocalDate): DatePreset[] {
  return [
    { id: 'none', label: t('budgetForms.dates.none'), date: null },
    ...([3, 6, 12] as const).map((months) => ({
      id: `months-${String(months)}`,
      label: t(`budgetForms.dates.months${String(months) as '3' | '6' | '12'}`),
      date: monthsLater(today, months),
    })),
  ];
}

/** The preset a value stands for, or `ON_A_DATE` for any other text. */
export function presetOf(
  presets: readonly DatePreset[],
  value: string,
): string {
  return presets.find((p) => (p.date ?? '') === value.trim())?.id ?? ON_A_DATE;
}
