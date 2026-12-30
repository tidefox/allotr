import type { BillScheduleView, LocalDate } from '@allotr/shared';
import { formatTerminalDate } from '@/features/today/format';
import { t } from '@/messages/t';

// A bill's schedule in words (docs/ui.md §6), such as `every 2 weeks on
// Friday`.

const locale = 'en';

const weekday = new Intl.DateTimeFormat(locale, {
  weekday: 'long',
  timeZone: 'UTC',
});
const monthName = new Intl.DateTimeFormat(locale, {
  month: 'long',
  timeZone: 'UTC',
});

const utc = (date: LocalDate) => new Date(`${date}T00:00:00Z`);

export function weekdayName(date: LocalDate): string {
  return weekday.format(utc(date));
}

export function scheduleWords(schedule: BillScheduleView): string {
  const { unit, every, anchor } = schedule;
  const day = schedule.day ?? 1;
  if (unit === 'week') {
    const name = anchor === null ? '' : weekdayName(anchor);
    return every === 1
      ? t('billSchedule.week', { weekday: name })
      : t('billSchedule.weeks', { every, weekday: name });
  }
  if (unit === 'month')
    return every === 1
      ? t('billSchedule.month', { day })
      : t('billSchedule.months', { every, day });
  const month = anchor === null ? '' : monthName.format(utc(anchor));
  return every === 1
    ? t('billSchedule.year', { day, month })
    : t('billSchedule.years', { every, day, month });
}

/** A due date, with its year when that is not `today`'s. */
export function formatDateWithYear(date: LocalDate, today: LocalDate): string {
  const text = formatTerminalDate(date, locale);
  const year = date.slice(0, 4);
  return year === today.slice(0, 4) ? text : `${text} ${year}`;
}
