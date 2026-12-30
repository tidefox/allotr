# 0052. The database is saved in pieces

- Status: Accepted
- Date: 2026-12-30

## Context

Every change rewrote the whole database in IndexedDB and wrote the whole JSON
export twice in the vault. At 16,000 entries that is 37 MB on the device and
about 7 MB for a sync tool to upload, for one entry.

## Decision

- The database is stored in 64 KB pieces under `[key, n]`, with a manifest of
  size and SHA-256 hashes under `key`. A save writes the pieces whose hash
  differs, and the manifest, in one transaction.
- An earlier build's single record is still read; the first save replaces it.
- If pieces are missing, opening fails. It never starts an empty ledger.
- Today's dated copy in the vault follows `latest.json` at most once an hour.
  The first write of a new day finishes the last day's copy.

## Consequences

- One entry writes about 1 MB on the device, whatever the ledger's size.
- Opening takes slightly longer (34 ms instead of 22 ms at 37 MB).
- An older build does not know the manifest: after a downgrade it starts empty
  and takes the data from the vault backup. That works only if the backup
  holds nothing the older build does not know: it refuses a newer format
  ([ADR 0051](0051-bill-parts.md)).
- If `latest.json` is damaged on its way to another device, the copy that device
  falls back to can be up to an hour old. It catches up without a question when
  the whole file arrives.
