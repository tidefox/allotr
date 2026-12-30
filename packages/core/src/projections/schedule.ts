import {
  addDays,
  daysBetween,
  lastDayOfMonth,
  localDate,
  type BillSchedule,
  type LocalDate,
  type ScheduleSegment,
  type ScheduleUnit,
} from '@allotr/shared';

// A bill's due dates (docs/domain.md "Bill schedules", ADR 0046). Pure
// calendar arithmetic: every due date any figure, list or check reads comes
// from here.

/** How often something falls due, without the days it holds for. */
export type Rhythm = Readonly<{
  unit: ScheduleUnit;
  every: number;
  /** Months and years: the wanted day of the month. */
  day?: number | undefined;
  /** A date of the rhythm; not needed for every month. */
  anchor?: LocalDate | undefined;
}>;

/** Every month on `day`, with no beginning and no end. */
export function monthlyOn(day: number): BillSchedule {
  return [{ unit: 'month', every: 1, day }];
}

/** The rhythm a schedule follows from now on. */
export function currentRhythm(schedule: BillSchedule): ScheduleSegment {
  const last = schedule.at(-1);
  if (last === undefined) throw new RangeError('A schedule has a segment.');
  return last;
}

// Months counted from year 0, so that they can be stepped and compared.
function monthOf(date: LocalDate): number {
  return Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;
}

/** The first day of a month counted by `monthOf`. */
function firstOfMonth(month: number): LocalDate {
  const year = String(Math.floor(month / 12)).padStart(4, '0');
  return localDate(`${year}-${String((month % 12) + 1).padStart(2, '0')}-01`);
}

// `day` in that month, or the month's last day when it is shorter.
function dayIn(month: number, day: number): LocalDate {
  const first = firstOfMonth(month);
  const last = lastDayOfMonth(first);
  return day >= Number(last.slice(8, 10)) ? last : addDays(first, day - 1);
}

const mod = (value: number, by: number) => ((value % by) + by) % by;

/** The days or months from one date of a rhythm to the next. */
function stepOf(rhythm: Rhythm): number {
  if (rhythm.unit === 'week') return 7 * rhythm.every;
  return rhythm.every * (rhythm.unit === 'year' ? 12 : 1);
}

// The last month the date functions can write.
const LAST_MONTH = 9999 * 12 + 11;

// A segment's due dates from `from` on, in order.
function* segmentDates(
  segment: ScheduleSegment,
  from: LocalDate,
): Generator<LocalDate, undefined> {
  const start =
    segment.from !== undefined && segment.from > from ? segment.from : from;
  const end = segment.until;
  const step = stepOf(segment);
  if (segment.unit === 'week') {
    const anchor = segment.anchor ?? start;
    const steps = Math.ceil(daysBetween(anchor, start) / step);
    let date = addDays(anchor, steps * step);
    while (end === undefined || date <= end) {
      yield date;
      date = addDays(date, step);
    }
    return;
  }
  const day = segment.day ?? 1;
  const phase = segment.anchor === undefined ? 0 : monthOf(segment.anchor);
  let month = monthOf(start);
  month += mod(phase - month, step);
  if (month <= LAST_MONTH && dayIn(month, day) < start) month += step;
  for (; month <= LAST_MONTH; month += step) {
    const date = dayIn(month, day);
    if (end !== undefined && date > end) return;
    yield date;
  }
}

/** The due dates from `window.from` up to, not including, `window.to`. */
export function scheduleDates(
  schedule: BillSchedule,
  window: Readonly<{ from: LocalDate; to: LocalDate }>,
): LocalDate[] {
  const dates: LocalDate[] = [];
  for (const segment of schedule) {
    for (const date of segmentDates(segment, window.from)) {
      if (date >= window.to) break;
      dates.push(date);
    }
  }
  return dates;
}

export function isDueDate(schedule: BillSchedule, date: LocalDate): boolean {
  return schedule.some(
    (segment) => segmentDates(segment, date).next().value === date,
  );
}

/** The first due date on or after `from` that is not in `settled`. */
export function nextOpenDue(
  schedule: BillSchedule,
  from: LocalDate,
  settled: ReadonlySet<LocalDate>,
): LocalDate | null {
  for (const segment of schedule) {
    for (const date of segmentDates(segment, from)) {
      if (!settled.has(date)) return date;
    }
  }
  return null;
}

// Whether two rhythms give the same dates wherever both hold.
function sameRhythm(a: Rhythm, b: Rhythm): boolean {
  if (a.unit !== b.unit || a.every !== b.every || a.day !== b.day) return false;
  const step = stepOf(a);
  if (step === 1 && a.unit !== 'week') return true;
  if (a.anchor === undefined || b.anchor === undefined) return false;
  const apart =
    a.unit === 'week'
      ? daysBetween(a.anchor, b.anchor)
      : monthOf(b.anchor) - monthOf(a.anchor);
  return mod(apart, step) === 0;
}

// Drops segments that hold no day, and joins neighbours of one rhythm when
// the gap between them holds none of its dates.
function normalise(segments: BillSchedule): BillSchedule {
  const joined: ScheduleSegment[] = [];
  for (const segment of segments) {
    const { from, until } = segment;
    if (from !== undefined && until !== undefined && from > until) continue;
    const last = joined.at(-1);
    if (
      last?.until !== undefined &&
      from !== undefined &&
      sameRhythm(last, segment) &&
      scheduleDates([{ ...last, until: undefined }], {
        from: addDays(last.until, 1),
        to: from,
      }).length === 0
    ) {
      joined[joined.length - 1] = { ...last, until };
      continue;
    }
    joined.push(segment);
  }
  return joined.map(compact);
}

// Leaves out what is unset, as the schedule is stored and exported.
function compact(segment: ScheduleSegment): ScheduleSegment {
  const { unit, every, day, anchor, from, until } = segment;
  return {
    unit,
    every,
    ...(day === undefined ? {} : { day }),
    ...(anchor === undefined || (unit === 'month' && every === 1)
      ? {}
      : { anchor }),
    ...(from === undefined ? {} : { from }),
    ...(until === undefined ? {} : { until }),
  };
}

/** A new bill's schedule: nothing falls due before `first`. */
export function startSchedule(rhythm: Rhythm, first: LocalDate): BillSchedule {
  return [compact({ ...rhythm, from: first })];
}

/**
 * The schedule after a change made on `today`. Due dates up to today, and
 * through the last one already paid or skipped, stay as they were; the new
 * rhythm holds after them, from `first` on when given. A calendar month that
 * had a due date gets no second one from a schedule in months or years.
 * Returns `schedule` itself when the change makes no difference.
 */
export function changeSchedule(
  schedule: BillSchedule,
  change: Readonly<{ rhythm: Rhythm; first?: LocalDate | undefined }>,
  today: LocalDate,
  settled: readonly LocalDate[],
): BillSchedule {
  const cut = settled.reduce(
    (latest, due) => (due > latest ? due : latest),
    today,
  );
  const after = addDays(cut, 1);
  const { rhythm, first } = change;
  if (
    sameRhythm(currentRhythm(schedule), rhythm) &&
    (first === undefined ||
      (scheduleDates(schedule, { from: after, to: first }).length === 0 &&
        (first <= cut || isDueDate(schedule, first))))
  ) {
    return schedule;
  }
  const kept = schedule
    .filter((s) => s.from === undefined || s.from <= cut)
    .map((s) =>
      s.until === undefined || s.until > cut ? { ...s, until: cut } : s,
    );
  let from = first !== undefined && first > after ? first : after;
  if (rhythm.unit !== 'week') {
    const month = monthOf(cut);
    const start = firstOfMonth(month);
    const taken =
      scheduleDates(kept, { from: start, to: after }).length > 0 ||
      settled.some((due) => due >= start && due <= cut);
    if (taken) {
      const next = firstOfMonth(month + 1);
      if (next > from) from = next;
    }
  }
  return normalise([...kept, { ...rhythm, from, until: undefined }]);
}

/**
 * The day of the month when `schedule` reads like plain every-month-on-a-day
 * for every due date from `since` on and for every payment and skip, else
 * null. Such a bill needs no stored schedule.
 */
export function plainMonthlyDay(
  schedule: BillSchedule,
  since: LocalDate,
  settled: readonly LocalDate[],
): number | null {
  const { unit, every, day } = currentRhythm(schedule);
  if (unit !== 'month' || every !== 1 || day === undefined) return null;
  const plain = monthlyOn(day);
  // Past the last boundary both repeat monthly, so two months settle it.
  const last = schedule
    .flatMap((s) => [s.from, s.until])
    .reduce<LocalDate>(
      (latest, date) => (date !== undefined && date > latest ? date : latest),
      since,
    );
  const window = { from: since, to: addDays(last, 63) };
  const same =
    scheduleDates(schedule, window).join() ===
      scheduleDates(plain, window).join() &&
    settled.every((due) => isDueDate(plain, due));
  return same ? day : null;
}
