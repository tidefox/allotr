-- Every posting belongs to the one local user, so an index on user_id alone
-- names every row. SQLite took it for the subqueries that ask, for each entry,
-- about that entry's postings, which made listing entries quadratic in the
-- ledger. Without it those find a posting by (transaction_id, position), the
-- table's unique key. No foreign key relies on the dropped index: those from
-- postings start at transaction_id, account_id or category_id.
DROP INDEX postings_user_id_idx;
