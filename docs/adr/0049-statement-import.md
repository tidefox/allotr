# 0049. A statement is reviewed, and each movement is recorded once

- Status: Accepted
- Date: 2026-12-30

## Context

A bank statement file has to be importable into a ledger in use (FR-I8). That
ledger already holds some of the same money: typed by hand, posted by a
recurring entry, imported earlier, or one side of a transfer. The main risk is
recording it twice. The file is also untrusted and often ambiguous.

## Decision

The user picks one account, sees every row, and confirms. Nothing is written
before that, and a confirmation is one database transaction. The rules are in
domain.md "Statement import".

**The file is read again on every request.** The client sends the file and its
choices, never rows. Confirming works the review out again.

**Parsers are our own**, pure and in `packages/parser`: CSV, OFX (1.x and 2.x)
and QIF. No dependency and no XML parser, so no entities are expanded.

**Nothing ambiguous is guessed.** Columns are proposed and confirmed; an
unclear date order or decimal mark is asked.

**A row is recognised by what it did to the account**, its postings, whatever
the entry's kind. In order: a key already stored; then an entry of the same
amount within **4 days**, matched one to one, nearest first. The key is the
bank's id where the file has one, else a fingerprint of date, amount and
description with its count within the file. It is stored with the row's date.

**A changed row is told from a second payment by what the file covers.** An
entry that has a key not found in the file is offered as the same only when
the key's date is within the file's first to last row dates, where the old row
should have been. On those two edge days, which may be partial, it must be a
row of the same day.

**Keys belong to the entry**, not the file. They are stored against the entry
first recorded and resolved through edits, reverts and restores when read, so
no write path has to move them. An entry may have several. A deleted entry
leaves its key behind: the row is shown as undone and left out until the user
includes it.

**Settled balances are not touched by default.** Rows before the opening day or
on or before the last reconciled day are left out, and can be included. A
file's closing balance is shown, never posted.

**An import can be undone as a whole**, through reversals. Entries changed
since stay and are counted. The keys it stored for what it takes back are
forgotten: a user undoes an import to do it again.

**The file is not kept.** Stored: the keys, which entries an import made, and
the column choices per account. The JSON bundle carries the keys
(`statementKeys`); it does not carry imports or column choices.

## Alternatives considered

- **Skip rows by date range.** Misses a late-posting payment and drops a
  missing one inside the range.
- **Match on description.** What a person types and what a bank prints rarely
  agree.
- **Store the key on the transaction row.** Entries are append-only, so every
  edit, revert and restore would have to copy it.
- **A parsing library per format.** More code from outside reading untrusted
  input, for formats that need little.

## Consequences

- A real payment can be taken for a changed one when a file covers the day of
  an earlier payment of the same amount and, unlike the bank, does not list it,
  as a filtered export would. The review shows each such row and the user can
  say it is different.
- A row changed on the first or last day of a file, and moved to another day at
  the same time, shows as new. So does a row whose entry was deleted and that
  comes back changed.
- A bank that gives an old id to another transaction is believed.
- Two equal amounts a few days apart can be paired with the wrong one of two
  hand-typed entries. The count stays right; the review shows each pair.
- A transfer between currencies cannot be made from a row.
- After a restore, or taking another device's data, an earlier import cannot be
  undone as a whole and columns are confirmed again.
