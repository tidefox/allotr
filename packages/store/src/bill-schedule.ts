import { billScheduleSchema, type BillSchedule } from '@allotr/shared';

/** The `bills.schedule` column; null when every month on `due_day`. */
export function storedSchedule(column: string | null): BillSchedule | null {
  return column === null ? null : billScheduleSchema.parse(JSON.parse(column));
}
