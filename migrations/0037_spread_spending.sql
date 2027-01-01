-- Spread spending (ADR 0054): spending the daily number takes from every day
-- left in the cycle instead of from its own day.
--
-- A category says what its new entries do: 1 spreads, 0 counts against the
-- day, and null follows the parent category (a top-level one counts against
-- the day). Only expense categories have a say.
ALTER TABLE categories ADD COLUMN spread INTEGER
  CHECK (spread IN (0, 1))
  CHECK (spread IS NULL OR kind = 'expense');

-- The choice is kept on each expense posting, so changing a category never
-- changes an entry already recorded, a split is divided by its lines, and an
-- undo or a restored copy has it like the rest of the posting. Entries from
-- before this migration count against their day, as they did.
ALTER TABLE postings ADD COLUMN spread INTEGER NOT NULL DEFAULT 0
  CHECK (spread IN (0, 1))
  CHECK (spread = 0 OR category_id IS NOT NULL);
