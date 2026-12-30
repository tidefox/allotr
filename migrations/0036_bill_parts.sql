-- Paying a due date in parts, and one entry paying several due dates
-- (docs/domain.md "Bill parts", ADR 0051). The table is rebuilt because a
-- due date may now have several rows. No other table refers to it.
--
-- amount_minor is how much of the entry went to this due date, in currency.
-- Both are NULL for a mark that settles its due date with the whole entry,
-- which every mark from before is.
--
-- due_minor is the amount the parts have to reach, noted once they did (or
-- when the user said that was all of it), so that a later change of the
-- bill does not open the due date again.
CREATE TABLE bill_payments_new (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  bill_id TEXT NOT NULL,
  due_on TEXT NOT NULL CHECK (
    due_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
    AND date(due_on) = due_on
  ),
  paid_on TEXT NOT NULL CHECK (
    paid_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
    AND date(paid_on) = paid_on
  ),
  transaction_id TEXT,
  created_at TEXT NOT NULL,
  recorded INTEGER NOT NULL DEFAULT 0
    CHECK (recorded IN (0, 1) AND (recorded = 0 OR transaction_id IS NOT NULL)),
  amount_minor INTEGER CHECK (
    amount_minor IS NULL
    OR (amount_minor > 0 AND transaction_id IS NOT NULL)
  ),
  currency TEXT CHECK (
    (currency IS NULL) = (amount_minor IS NULL)
    AND (currency IS NULL OR currency GLOB '[A-Z][A-Z][A-Z]')
  ),
  due_minor INTEGER
    CHECK (due_minor IS NULL OR (due_minor > 0 AND amount_minor IS NOT NULL)),
  FOREIGN KEY (bill_id, user_id) REFERENCES bills (id, user_id)
    ON DELETE CASCADE,
  FOREIGN KEY (transaction_id, user_id) REFERENCES transactions (id, user_id)
) STRICT;

INSERT INTO bill_payments_new (
  id, user_id, bill_id, due_on, paid_on, transaction_id, created_at, recorded
)
SELECT
  id, user_id, bill_id, due_on, paid_on, transaction_id, created_at, recorded
FROM bill_payments;

DROP TABLE bill_payments;
ALTER TABLE bill_payments_new RENAME TO bill_payments;

CREATE INDEX bill_payments_user_id_idx ON bill_payments (user_id);
CREATE INDEX bill_payments_transaction_id_idx ON bill_payments (transaction_id);
CREATE INDEX bill_payments_bill_id_due_on_idx ON bill_payments (bill_id, due_on);
-- A due date has one whole mark at most, and counts an entry once.
CREATE UNIQUE INDEX bill_payments_whole_idx
  ON bill_payments (bill_id, due_on) WHERE amount_minor IS NULL;
CREATE UNIQUE INDEX bill_payments_entry_idx
  ON bill_payments (bill_id, due_on, transaction_id);
