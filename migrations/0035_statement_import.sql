-- Importing bank statement files (docs/domain.md "Statement import",
-- ADR 0049). Neither the file nor a row that was left out is stored.

-- One confirmed import, kept so that it can be undone as a whole.
CREATE TABLE statement_imports (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  account_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  undone_at TEXT,
  UNIQUE (id, user_id),
  FOREIGN KEY (account_id, user_id) REFERENCES accounts (id, user_id)
) STRICT;

CREATE INDEX statement_imports_user_id_idx
  ON statement_imports (user_id, created_at);

-- How a row of a statement is known again: the bank's id, or a fingerprint
-- of its date, amount and text. transaction_id is the entry the row was
-- tied to; later versions of it are followed when read, and an undone one
-- leaves the row out. It is null only for a row whose entry was already
-- undone in the ledger a bundle came from. import_id is the import that
-- wrote the key, null for one from a bundle. row_date is the day the row
-- itself gave: a file that covers it and lacks the key has the row worded or
-- numbered otherwise. An entry may have several keys of one kind.
CREATE TABLE statement_keys (
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  account_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('bank', 'print')),
  key TEXT NOT NULL CHECK (length(key) BETWEEN 1 AND 255),
  transaction_id TEXT,
  import_id TEXT,
  row_date TEXT NOT NULL,
  PRIMARY KEY (user_id, account_id, kind, key),
  FOREIGN KEY (account_id, user_id) REFERENCES accounts (id, user_id),
  FOREIGN KEY (transaction_id, user_id) REFERENCES transactions (id, user_id)
    ON DELETE CASCADE,
  FOREIGN KEY (import_id, user_id) REFERENCES statement_imports (id, user_id)
) STRICT;

-- What an import wrote: entries it recorded, and entries of another account
-- it turned into a transfer (original_id is what was there before).
CREATE TABLE statement_import_entries (
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  import_id TEXT NOT NULL,
  transaction_id TEXT NOT NULL,
  original_id TEXT,
  PRIMARY KEY (import_id, transaction_id),
  FOREIGN KEY (import_id, user_id) REFERENCES statement_imports (id, user_id)
    ON DELETE CASCADE,
  FOREIGN KEY (transaction_id, user_id) REFERENCES transactions (id, user_id)
    ON DELETE CASCADE
) STRICT;

CREATE INDEX statement_import_entries_user_id_idx
  ON statement_import_entries (user_id);

-- The columns chosen for CSV files of one account with the same header.
CREATE TABLE statement_mappings (
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  account_id TEXT NOT NULL,
  columns_key TEXT NOT NULL,
  mapping TEXT NOT NULL CHECK (json_valid(mapping)),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, account_id, columns_key),
  FOREIGN KEY (account_id, user_id) REFERENCES accounts (id, user_id)
) STRICT;
