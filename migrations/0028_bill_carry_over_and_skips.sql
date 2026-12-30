-- Unpaid due dates stay reserved until they are paid or skipped
-- (docs/domain.md "Daily usable").
--
-- carry_from is the day from which a bill's unpaid due dates carry over into
-- later cycles. Older due dates may have been paid without being marked, so
-- an existing bill starts at the last day something was recorded: the latest
-- entry or payment mark, or the bill itself when that is later. The days are
-- UTC, the only ones stored for an instant.
ALTER TABLE bills ADD COLUMN carry_from TEXT CHECK (
  carry_from IS NULL OR (
    carry_from GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
    AND date(carry_from) = carry_from
  )
);

UPDATE bills
SET carry_from = date(max(
  bills.created_at,
  coalesce(
    (SELECT max(t.created_at) FROM transactions AS t
     WHERE t.user_id = bills.user_id),
    ''
  ),
  coalesce(
    (SELECT max(p.created_at) FROM bill_payments AS p
     WHERE p.user_id = bills.user_id),
    ''
  )
));

-- A due date the user said will not be paid. It is not a payment, and like
-- one it is not the ledger: taking it back deletes the row.
CREATE TABLE bill_skips (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  bill_id TEXT NOT NULL,
  due_on TEXT NOT NULL CHECK (
    due_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
    AND date(due_on) = due_on
  ),
  skipped_on TEXT NOT NULL CHECK (
    skipped_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
    AND date(skipped_on) = skipped_on
  ),
  created_at TEXT NOT NULL,
  UNIQUE (bill_id, due_on),
  FOREIGN KEY (bill_id, user_id) REFERENCES bills (id, user_id)
    ON DELETE CASCADE
) STRICT;

CREATE INDEX bill_skips_user_id_idx ON bill_skips (user_id);
