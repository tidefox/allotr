# Migrations

Forward-only SQL migrations for the SQLite database
([ADR 0004](../docs/adr/0004-sqlite-kysely.md)). They are built into the
plugin, which applies the pending ones in one transaction when it opens the
database: if one fails, none is kept. A database with a migration the build
does not know is refused.

- Name files `NNNN_lower_snake_case.sql`, numbered in order.
- Never edit or delete a file once merged; the plugin refuses to open the
  database if an applied file changed. Fix mistakes with a new migration.
- Declare tables `STRICT`. Every user-owned table has a `user_id` column.
- Do not use `BEGIN`, `COMMIT` or `VACUUM`; the runner owns the transaction.
- Keep SQL portable where practical so a Postgres dialect can follow.
- After adding a migration, run `pnpm --filter @allotr/obsidian db:codegen` and
  commit the regenerated `packages/store/src/schema.ts`.
