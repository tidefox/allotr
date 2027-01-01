-- Spread spending (ADR 0054): an entry follows its category, whatever the
-- category says now, unless the user chose for that entry. The posting keeps
-- only that choice: 1 spreads it, 0 counts it against its day, and null
-- follows the category.
--
-- 0037 kept the outcome instead. A line it marked as spread in a category
-- that does not spread was chosen by hand, so it stays chosen; every other
-- line follows its category.
ALTER TABLE postings ADD COLUMN spread_choice INTEGER
  CHECK (spread_choice IN (0, 1))
  CHECK (spread_choice IS NULL OR category_id IS NOT NULL);

DROP TRIGGER postings_no_update;

UPDATE postings SET spread_choice = 1
WHERE spread = 1
  AND NOT EXISTS (
    SELECT 1
    FROM categories AS c
    LEFT JOIN categories AS parent ON parent.id = c.parent_id
    WHERE c.id = postings.category_id
      AND coalesce(c.spread, parent.spread, 0) = 1
  );

CREATE TRIGGER postings_no_update
BEFORE UPDATE ON postings
BEGIN
  SELECT RAISE(ABORT, 'postings are append-only');
END;

ALTER TABLE postings DROP COLUMN spread;
