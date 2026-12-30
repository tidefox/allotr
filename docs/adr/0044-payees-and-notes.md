# 0044. A note and a payee are separate things

- Status: Accepted
- Date: 2026-12-30

## Context

An entry had one free-text field, its note, and the ledger treated it as the
payee: the top payees report, "same payee" in the entry detail and the `payee`
list filter all read it. A note says what an entry is, so words such as
"Withdrawal" were listed as someone who had been paid. People mostly type
notes, and the quick ways of adding an entry build on them.

## Decision

- **What is typed stays a note.** Recent notes, prefix lookup and the usual
  account and category work from notes as before. Existing notes are neither
  migrated nor copied.
- **A payee is a separate, optional field** of an expense or income entry.
  Transfers, balance adjustments, opening balances and lent or borrowed money
  have none.
- **Payees are records:** a name, unique per user ignoring case, width forms
  and extra spaces, and a default category for expenses and one for income.
  They are made by typing a new name, and can be renamed, merged, archived,
  or deleted while no entry names them.
- **An entry stores the payee's id.** A merged payee keeps its row with
  `merged_into_id`, as a category does, so its spelling still leads to the
  other and no committed entry is rewritten. A rename or merge shows on all
  past entries.
- **A payee brings a category** to a new entry: its default, else the last one
  used with it. It never replaces a chosen one.
- The payee report, "same payee" and the `payee` filter read the payee only.
  Search reads notes and payee names.
- The command grammar has no payee syntax.
- **Events:** an entry with a payee is written with schema 2 and `payeeId`; one
  without is still written as schema 1, without the field
  (ADR 0035). Payee records are configuration, which has no events yet.
- **Exports:** the bundle (version 1) has an optional `payees` list and `payee`
  on entries, written only when used; CSV has a last column `payee`; Beancount
  writes the payee in its payee position with the note as narration.

ADR 0041 speaks of the usual account and category "for that payee"; that
suggestion comes from the note.

## Alternatives considered

- **Keep one field.** No new storage, but the report keeps listing notes as
  people, and a shop cannot be renamed or merged without rewriting entries.
- **Copy existing notes into payees.** The report would look full at once, of
  exactly the wrong entries, and someone would have to clean it up.
- **A free-text payee column.** Simple, but every spelling is another payee,
  and renaming or merging means rewriting committed entries.

## Consequences

- A ledger whose user only types notes has an empty payee report until a payee
  is added, and the report says how.
- A build without payees turns read-only on a ledger whose events use
  schema 2 (ADR 0035), and cannot import a bundle that has payees.
- `transactions.payee_id` was added to an existing table, so a trigger, not a
  composite foreign key, holds it to the same user.
