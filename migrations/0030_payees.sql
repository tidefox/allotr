-- Payees (ADR 0044). Who was paid, or who paid, is a record of its own,
-- apart from an entry's note. `name_key` is the name as two spellings are
-- compared (`spellingKey` in packages/shared), unique per user. A payee
-- merged into another keeps its row: entries stay as committed and resolve
-- through `merged_into_id`, and its spelling still finds the payee.
CREATE TABLE payees (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  name_key TEXT NOT NULL CHECK (name_key <> ''),
  expense_category_id TEXT,
  income_category_id TEXT,
  merged_into_id TEXT,
  archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (id, user_id),
  UNIQUE (user_id, name_key),
  FOREIGN KEY (expense_category_id, user_id)
    REFERENCES categories (id, user_id),
  FOREIGN KEY (income_category_id, user_id)
    REFERENCES categories (id, user_id),
  FOREIGN KEY (merged_into_id, user_id) REFERENCES payees (id, user_id)
) STRICT;

-- The payee of an expense or income. Entries are append-only, so this is set
-- when the entry is written and changed only by an edit. SQLite cannot add a
-- composite foreign key to a table in place, and `transactions` is not
-- rebuilt, so a trigger keeps the payee in the entry's user.
ALTER TABLE transactions ADD COLUMN payee_id TEXT
  REFERENCES payees (id)
  CHECK (payee_id IS NULL OR kind IN ('expense', 'income'));

CREATE INDEX transactions_payee_id_idx ON transactions (payee_id);

CREATE TRIGGER transactions_payee_user
BEFORE INSERT ON transactions
WHEN NEW.payee_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'a payee belongs to the user of the entry')
  WHERE NOT EXISTS (
    SELECT 1 FROM payees WHERE id = NEW.payee_id AND user_id = NEW.user_id
  );
END;
