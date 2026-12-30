-- Refunds (ADR 0045). A refund is an expense entry whose category legs are
-- negative; this table says which purchase it refunds. Like a withdrawal
-- link, it is a setting beside the entries and never changes their postings.
--
-- Moving a link to the new version of an edited entry, or unlinking it, sets
-- `removed_at` and keeps the row. A refund has at most one active link. What
-- the purchase can still take is core's to say when the entry is written.
--
-- `income_category_id` and `income_payee_id` are set when an income entry was
-- linked as a refund: what it was, so unlinking can bring it back.
CREATE TABLE refund_links (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  refund_id TEXT NOT NULL,
  purchase_id TEXT NOT NULL,
  income_category_id TEXT,
  income_payee_id TEXT,
  created_at TEXT NOT NULL,
  removed_at TEXT,
  CHECK (refund_id <> purchase_id),
  FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  FOREIGN KEY (refund_id, user_id) REFERENCES transactions (id, user_id)
    ON DELETE CASCADE,
  FOREIGN KEY (purchase_id, user_id) REFERENCES transactions (id, user_id)
    ON DELETE CASCADE,
  FOREIGN KEY (income_category_id, user_id)
    REFERENCES categories (id, user_id),
  FOREIGN KEY (income_payee_id, user_id) REFERENCES payees (id, user_id)
) STRICT;

CREATE INDEX refund_links_user_id_idx ON refund_links (user_id);
CREATE INDEX refund_links_purchase_id_idx ON refund_links (purchase_id);
CREATE UNIQUE INDEX refund_links_refund_id_idx
  ON refund_links (refund_id) WHERE removed_at IS NULL;
