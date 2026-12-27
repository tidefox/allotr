import {
  isLocalDate,
  isLocalTime,
  addDays,
  daysBetween,
  type LocalDate,
  type LocalTime,
} from '@allotr/shared';

// `date` and `time` of docs/grammar.md. Both are read strictly: two digits
// for the day, month and hour, four for the year.

export type Reading<T> =
  | Readonly<{ kind: 'ok'; value: T }>
  /** Stops half-way at the end of the line. */
  | Readonly<{ kind: 'partial' }>
  | Readonly<{
      kind: 'invalid' | 'ambiguous';
      suggestion: string | null;
      candidates: readonly string[];
    }>;

const WORDS: ReadonlyMap<string, number> = new Map([
  ['today', 0],
  ['yesterday', -1],
  ['yday', -1],
]);
export const dateWords: readonly string[] = [...WORDS.keys()];

/** Whether a word is meant as a date, readable or not. */
export function looksLikeDate(text: string): boolean {
  return (
    WORDS.has(text.toLowerCase()) ||
    /^\p{Nd}+\/[\p{Nd}/]*$/u.test(text) ||
    /^\d{4}-\d{1,2}-\d{1,2}$/.test(text)
  );
}

export function looksLikeTime(text: string): boolean {
  return /^\p{Nd}+:[\p{Nd}:]*$/u.test(text);
}

const two = (n: number) => String(n).padStart(2, '0');

function dateOf(year: number, month: number, day: number): LocalDate | null {
  const text = `${String(year).padStart(4, '0')}-${two(month)}-${two(day)}`;
  return isLocalDate(text) ? text : null;
}

/** As the grammar writes it, always with the year. */
function written(date: LocalDate): string {
  const [year = '', month = '', day = ''] = date.split('-');
  return `${day}/${month}/${year}`;
}

const invalid = (suggestion: string | null): Reading<LocalDate> => ({
  kind: 'invalid',
  suggestion,
  candidates: [],
});

function lastDay(year: number, month: number): number {
  for (let day = 31; day > 27; day -= 1) {
    if (dateOf(year, month, day) !== null) return day;
  }
  return 28;
}

// Without a year it is this year's, unless that is still to come: 28/12
// typed in January may be last month's or next winter's.
function withoutYear(
  day: number,
  month: number,
  today: LocalDate,
): Reading<LocalDate> {
  const year = Number(today.slice(0, 4));
  const current = dateOf(year, month, day);
  if (current !== null && current <= today) {
    return { kind: 'ok', value: current };
  }
  const last = dateOf(year - 1, month, day);
  if (current === null) {
    if (last !== null) return invalid(written(last));
    if (month < 1 || month > 12 || day < 1 || day > 31) return invalid(null);
    const end = withoutYear(lastDay(year, month), month, today);
    if (end.kind === 'partial') return invalid(null);
    return invalid(
      end.kind === 'ok'
        ? `${two(lastDay(year, month))}/${two(month)}`
        : end.suggestion,
    );
  }
  const candidates = [current, ...(last === null ? [] : [last])]
    .sort(
      (a, b) =>
        Math.abs(daysBetween(today, a)) - Math.abs(daysBetween(today, b)),
    )
    .map(written);
  return { kind: 'ambiguous', suggestion: candidates[0] ?? null, candidates };
}

/** The strict form nearest to a date written another way. */
function repaired(text: string, today: LocalDate): string | null {
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
  if (iso !== null) {
    const date = dateOf(Number(iso[1]), Number(iso[2]), Number(iso[3]));
    return date === null ? null : written(date);
  }
  const loose = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?$/.exec(text);
  if (loose === null) return null;
  const [day, month] = [Number(loose[1]), Number(loose[2])];
  const typedYear = loose[3];
  const attempt = (d: number, m: number): string | null => {
    if (typedYear !== undefined) {
      const year = Number(typedYear) + (typedYear.length === 2 ? 2000 : 0);
      if (m < 1 || m > 12 || d < 1 || d > 31) return null;
      const date = dateOf(year, m, Math.min(d, lastDay(year, m)));
      return date === null ? null : written(date);
    }
    const reading = withoutYear(d, m, today);
    if (reading.kind === 'ok') return `${two(d)}/${two(m)}`;
    return reading.kind === 'partial' ? null : reading.suggestion;
  };
  return attempt(day, month) ?? attempt(month, day);
}

export function readDate(
  text: string,
  today: LocalDate,
  atEnd: boolean,
): Reading<LocalDate> {
  const shift = WORDS.get(text.toLowerCase());
  if (shift !== undefined) return { kind: 'ok', value: addDays(today, shift) };
  const strict = /^(\d{2})\/(\d{2})(?:\/(\d{4}))?$/.exec(text);
  if (strict !== null) {
    const [day, month] = [Number(strict[1]), Number(strict[2])];
    const reading =
      strict[3] === undefined
        ? withoutYear(day, month, today)
        : dateOf(Number(strict[3]), month, day);
    if (reading === null) return invalid(repaired(text, today));
    if (typeof reading === 'string') return { kind: 'ok', value: reading };
    return reading.kind === 'invalid'
      ? invalid(repaired(text, today))
      : reading;
  }
  const half = /^(\d{2})\/(?:(\d)|(\d{2})\/(?:\d|\d{3})?)?$/.exec(text);
  if (atEnd && half !== null) {
    const day = Number(half[1]);
    const month = Number(half[3] ?? '1');
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
      return { kind: 'partial' };
    }
  }
  return invalid(repaired(text, today));
}

export function readTime(text: string, atEnd: boolean): Reading<LocalTime> {
  if (isLocalTime(text)) return { kind: 'ok', value: text };
  if (atEnd && /^(?:[01]\d|2[0-3]):[0-5]?$/.test(text)) {
    return { kind: 'partial' };
  }
  const padded = `0${text}`;
  return {
    kind: 'invalid',
    suggestion: isLocalTime(padded) ? padded : null,
    candidates: [],
  };
}
