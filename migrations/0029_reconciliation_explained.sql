-- Balance adjustments (ADR 0043). Giving an adjustment a category turns it
-- into an ordinary entry, while the account stays reconciled as of that
-- date. The row keeps its link to the adjustment and says it was explained.

ALTER TABLE reconciliations
  ADD COLUMN explained INTEGER NOT NULL DEFAULT 0 CHECK (explained IN (0, 1));
