-- Matching logged expenses to bills (docs/domain.md "Matching a bill
-- payment", ADR 0047).
--
-- A suggestion the user turned down: this entry is not what paid this due
-- date. Losing a row only brings the suggestion back, so these are not in
-- the bundle.
CREATE TABLE bill_match_dismissals (
  user_id TEXT NOT NULL,
  bill_id TEXT NOT NULL,
  due_on TEXT NOT NULL CHECK (
    due_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
    AND date(due_on) = due_on
  ),
  transaction_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (bill_id, due_on, transaction_id),
  FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  FOREIGN KEY (bill_id, user_id) REFERENCES bills (id, user_id)
    ON DELETE CASCADE,
  FOREIGN KEY (transaction_id, user_id) REFERENCES transactions (id, user_id)
    ON DELETE CASCADE
) STRICT;

CREATE INDEX bill_match_dismissals_user_id_idx
  ON bill_match_dismissals (user_id);
CREATE INDEX bill_match_dismissals_transaction_id_idx
  ON bill_match_dismissals (transaction_id);

-- A payment mark now stands only while its entry does. Until now an edit
-- left the mark on the version it replaced, so move each such mark to the
-- version that stands, when that one still paid from the same account. A
-- mark whose entry has no such version is left: it no longer counts.
WITH RECURSIVE chain (payment_id, user_id, linked_id, entry_id) AS (
  SELECT id, user_id, transaction_id, transaction_id
  FROM bill_payments
  WHERE transaction_id IS NOT NULL
  UNION
  SELECT c.payment_id, c.user_id, c.linked_id, r.replacement_id
  FROM chain AS c
  JOIN transaction_replacements AS r
    ON r.user_id = c.user_id AND r.original_id = c.entry_id
),
standing (payment_id, entry_id) AS (
  SELECT c.payment_id, c.entry_id
  FROM chain AS c
  WHERE c.entry_id <> c.linked_id
    AND NOT EXISTS (
      SELECT 1 FROM transactions AS u
      WHERE u.user_id = c.user_id AND u.reverses_id = c.entry_id
    )
    AND EXISTS (
      SELECT 1 FROM postings AS was
      JOIN postings AS now
        ON now.user_id = was.user_id AND now.account_id = was.account_id
      WHERE was.user_id = c.user_id
        AND was.transaction_id = c.linked_id
        AND now.transaction_id = c.entry_id
        AND was.amount_minor < 0
        AND now.amount_minor < 0
    )
)
UPDATE bill_payments
SET transaction_id = standing.entry_id
FROM standing
WHERE standing.payment_id = bill_payments.id;
