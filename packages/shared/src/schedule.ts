import { z } from 'zod';
import { localDateSchema } from './dates.ts';

// How often a bill falls due (docs/domain.md "Bill schedules", ADR 0046).

export const scheduleUnitSchema = z.enum(['week', 'month', 'year']);
export type ScheduleUnit = z.infer<typeof scheduleUnitSchema>;

/** The most weeks, months or years between two due dates. */
export const MAX_SCHEDULE_EVERY: Readonly<Record<ScheduleUnit, number>> = {
  week: 52,
  month: 36,
  year: 10,
};

const everySchema = z.int().min(1);
const scheduleDaySchema = z.int().min(1).max(31);

function withinLimit(value: { unit: ScheduleUnit; every: number }): boolean {
  return value.every <= MAX_SCHEDULE_EVERY[value.unit];
}

const limitError = {
  error: 'Repeat at most every 52 weeks, 36 months or 10 years',
  path: ['every'],
};

// The wanted day of the month, in the month of `date`.
function fallsOn(date: string, day: number): boolean {
  const [year, month, dayOfMonth] = date.split('-').map(Number) as [
    number,
    number,
    number,
  ];
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return dayOfMonth === Math.min(day, last);
}

/** A schedule as a request states it: how often, from which due date. */
export const billScheduleInputSchema = z
  .strictObject({
    unit: scheduleUnitSchema,
    every: everySchema,
    /** The first or next due date; none fall before it. */
    first: localDateSchema,
    /**
     * Months and years: the wanted day of the month, when `first` is in a
     * shorter month (31 with a `first` of 30 April). The day of `first` when
     * left out.
     */
    day: scheduleDaySchema.optional(),
  })
  .refine(withinLimit, limitError)
  .refine((s) => s.day === undefined || s.unit !== 'week', {
    error: 'A weekly schedule has no day of the month',
    path: ['day'],
  })
  .refine((s) => s.day === undefined || fallsOn(s.first, s.day), {
    error: 'The first due date does not fall on that day of the month',
    path: ['day'],
  });
export type BillScheduleInput = z.infer<typeof billScheduleInputSchema>;

/** A bill's current schedule as the API reports it. */
export const billScheduleViewSchema = z.object({
  unit: scheduleUnitSchema,
  every: everySchema,
  /** The wanted day of the month; null for weeks. */
  day: scheduleDaySchema.nullable(),
  /**
   * A date of the schedule, which gives the weekday of a weekly one and the
   * months of one that is not every month; null for every month.
   */
  anchor: localDateSchema.nullable(),
});
export type BillScheduleView = z.infer<typeof billScheduleViewSchema>;

/**
 * One rhythm and the days it holds for, both ends included; open where
 * absent.
 */
export const scheduleSegmentSchema = z
  .strictObject({
    unit: scheduleUnitSchema,
    every: everySchema,
    /** Months and years. */
    day: scheduleDaySchema.optional(),
    /** Fixes the weekday or the months; not needed for every month. */
    anchor: localDateSchema.optional(),
    from: localDateSchema.optional(),
    until: localDateSchema.optional(),
  })
  .refine(withinLimit, limitError)
  .refine((s) => (s.unit === 'week') === (s.day === undefined), {
    error: 'Months and years need a day of the month, weeks have none',
    path: ['day'],
  })
  .refine(
    (s) => s.anchor !== undefined || (s.unit === 'month' && s.every === 1),
    { error: 'This schedule needs an anchor date', path: ['anchor'] },
  );
export type ScheduleSegment = z.infer<typeof scheduleSegmentSchema>;

/**
 * A bill's due dates over its whole life: segments in date order that do not
 * overlap. A change of schedule ends one and starts the next.
 */
export const billScheduleSchema = z
  .array(scheduleSegmentSchema)
  .min(1)
  .max(200)
  .refine(
    (segments) =>
      segments.every((segment, at) => {
        const next = segments[at + 1];
        if (next === undefined) return true;
        return (
          segment.until !== undefined &&
          next.from !== undefined &&
          segment.until < next.from
        );
      }),
    { error: 'Schedule segments are out of order or overlap' },
  );
export type BillSchedule = readonly ScheduleSegment[];
