-- A merged category counts as the one it was merged into, so a budget still in
-- use on it counts nothing, and an export then plans twice for one category,
-- which an import refuses. Merging now ends such a budget; this ends the ones
-- left by earlier merges, on the day of the merge.
UPDATE budgets
SET ended_on = (
  SELECT date(c.updated_at)
  FROM categories AS c
  WHERE c.id = budgets.category_id AND c.user_id = budgets.user_id
)
WHERE ended_on IS NULL
  AND EXISTS (
    SELECT 1
    FROM categories AS c
    WHERE c.id = budgets.category_id
      AND c.user_id = budgets.user_id
      AND c.merged_into_id IS NOT NULL
  );
