-- Repeating income and transfers (docs/domain.md "Recurring entries",
-- ADR 0048).
--
-- A template: nothing here is money, and no figure reads it. schedule is the
-- segments of the due dates as JSON (billScheduleSchema in packages/shared).
-- since is the day from which due dates are open, auto_from the day from
-- which auto-posting records them.
CREATE TABLE recurring (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('income', 'transfer')),
  mode TEXT NOT NULL CHECK (mode IN ('remind', 'auto', 'off')),
  -- Where income arrives, or where a transfer leaves.
  account_id TEXT NOT NULL,
  to_account_id TEXT,
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  currency TEXT NOT NULL,
  received_minor INTEGER CHECK (received_minor > 0),
  received_currency TEXT,
  category_id TEXT,
  note TEXT,
  payee_id TEXT,
  schedule TEXT NOT NULL CHECK (json_valid(schedule)),
  since TEXT NOT NULL CHECK (
    since GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
    AND date(since) = since
  ),
  auto_from TEXT NOT NULL CHECK (
    auto_from GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
    AND date(auto_from) = auto_from
  ),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK ((kind = 'transfer') = (to_account_id IS NOT NULL)),
  CHECK (kind = 'income' OR (category_id IS NULL AND payee_id IS NULL)),
  CHECK (kind = 'transfer' OR category_id IS NOT NULL),
  CHECK ((received_minor IS NULL) = (received_currency IS NULL)),
  CHECK (kind = 'transfer' OR received_minor IS NULL),
  UNIQUE (id, user_id),
  FOREIGN KEY (account_id, user_id) REFERENCES accounts (id, user_id),
  FOREIGN KEY (to_account_id, user_id) REFERENCES accounts (id, user_id),
  FOREIGN KEY (category_id, user_id) REFERENCES categories (id, user_id),
  FOREIGN KEY (payee_id, user_id) REFERENCES payees (id, user_id)
) STRICT;

CREATE INDEX recurring_user_id_idx ON recurring (user_id);

CREATE TABLE recurring_tags (
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  recurring_id TEXT NOT NULL,
  tag_id TEXT NOT NULL,
  PRIMARY KEY (recurring_id, tag_id),
  FOREIGN KEY (recurring_id, user_id) REFERENCES recurring (id, user_id)
    ON DELETE CASCADE,
  FOREIGN KEY (tag_id, user_id) REFERENCES tags (id, user_id)
    ON DELETE CASCADE
) STRICT;

CREATE INDEX recurring_tags_user_id_idx ON recurring_tags (user_id);
CREATE INDEX recurring_tags_tag_id_idx ON recurring_tags (tag_id);

-- What became of a due date. A row, whatever it says, means auto-posting
-- never records that date (again). 'logged' counts only while its entry is in
-- effect; 'open' waits for the user. Losing an entry's row is not possible:
-- entries are never deleted.
CREATE TABLE recurring_dates (
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  recurring_id TEXT NOT NULL,
  due_on TEXT NOT NULL CHECK (
    due_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
    AND date(due_on) = due_on
  ),
  outcome TEXT NOT NULL CHECK (outcome IN ('logged', 'skipped', 'open')),
  transaction_id TEXT,
  auto INTEGER NOT NULL DEFAULT 0 CHECK (auto IN (0, 1)),
  created_at TEXT NOT NULL,
  PRIMARY KEY (recurring_id, due_on),
  CHECK ((outcome = 'logged') = (transaction_id IS NOT NULL)),
  FOREIGN KEY (recurring_id, user_id) REFERENCES recurring (id, user_id)
    ON DELETE CASCADE,
  FOREIGN KEY (transaction_id, user_id) REFERENCES transactions (id, user_id)
    ON DELETE CASCADE
) STRICT;

-- One entry logs at most one due date.
CREATE UNIQUE INDEX recurring_dates_transaction_idx
  ON recurring_dates (transaction_id) WHERE transaction_id IS NOT NULL;
CREATE INDEX recurring_dates_user_id_idx ON recurring_dates (user_id);

-- Reminders gain a kind, which the CHECK cannot do without a new table.
-- Nothing refers to reminders.
CREATE TABLE reminders_new (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (
    kind IN (
      'bill_due', 'iou_due', 'iou_overdue', 'weekly_review', 'recurring_due'
    )
  ),
  dedupe_key TEXT NOT NULL CHECK (length(dedupe_key) > 0),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  -- A path inside the app that the reminder opens.
  url TEXT NOT NULL,
  created_at TEXT NOT NULL,
  read_at TEXT,
  UNIQUE (user_id, dedupe_key)
) STRICT;

INSERT INTO reminders_new SELECT * FROM reminders;
DROP TABLE reminders;
ALTER TABLE reminders_new RENAME TO reminders;
CREATE INDEX reminders_user_created_idx ON reminders (user_id, created_at DESC);
