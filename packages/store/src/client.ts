// Which kind of client is behind the request being served. Entries written
// through the API record it, so the ledger can later say "added in the app"
// or "added by chat" (migration 0018). It is shown to the user for
// information and never used to decide what is allowed.
//
// The ledger asks a provider for the client instead of holding request state
// itself. The API installs one; without it, entries record no client.

export type EntryClient = 'web' | 'chat';

export type ClientProvider = () => EntryClient | null;

let provider: ClientProvider = () => null;

/** Installs the source of the current request's client. */
export function setClientProvider(next: ClientProvider): void {
  provider = next;
}

export function currentClient(): EntryClient | null {
  return provider();
}
