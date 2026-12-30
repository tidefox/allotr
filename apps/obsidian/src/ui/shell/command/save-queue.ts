// Entries leave the log panel one behind the other: the panel closes as soon
// as one is submitted, so the next can be typed while it is saved. Saving in
// turn keeps the ledger in the order typed, and lets each entry's cover be
// asked with the one before it already in.

let last: Promise<void> = Promise.resolve();
let waiting = 0;

/** Whether an entry is still on its way into the ledger. */
export function isSaving(): boolean {
  return waiting > 0;
}

/** Runs `save` once the saves before it have ended, however they ended. */
export function inTurn(save: () => Promise<void>): Promise<void> {
  waiting += 1;
  const done = last.then(save).finally(() => {
    waiting -= 1;
  });
  // A failed save is its caller's to report; the next one still runs.
  last = done.catch(() => undefined);
  return done;
}
