-- Bills that are not due every month on one day (docs/domain.md "Bill
-- schedules", ADR 0046).
--
-- schedule is the bill's segments in date order, as JSON (billScheduleSchema
-- in packages/shared). NULL, as for every bill that was there before, means
-- every month on due_day. When it is set, due_day follows its last segment
-- and only orders lists.
ALTER TABLE bills ADD COLUMN schedule TEXT CHECK (
  schedule IS NULL OR json_valid(schedule)
);
