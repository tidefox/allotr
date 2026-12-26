# Privacy

Allotr has no telemetry, analytics, crash reporting or install counting
([ADR 0011](adr/0011-no-telemetry.md)). It makes **no outbound requests**.

## Where your data is

| Place | What | Who else can read it |
|---|---|---|
| IndexedDB on each device | The ledger database and up to five safety copies | Anyone with access to the device, and other plugins in the same vault |
| `Allotr/devices/` in your vault | JSON exports of the whole ledger, with dated copies, and each device's name | Anyone who can read the vault: your sync service, and anyone you share or publish it to |
| Files you export | Whatever you exported (JSON, CSV or Beancount) | Wherever you put it |

None of it is encrypted by Allotr
([ADR 0036](adr/0036-local-data-encryption.md)). Do not publish a vault that
holds a ledger, or keep it in a public repository.

Your sync tool, if you use one, sends the vault's files wherever it is set up
to; that is between you and that tool.

## Links

A community theme shows a credit link. It opens in your browser only when you
tap it.

## Outbound calls

None. Adding one means adding a row here and an ADR.
