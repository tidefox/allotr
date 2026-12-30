// A backup is only worth having if it can be restored, so now and then the
// export that was just written is imported into a throwaway database and
// compared with the ledger it came from. Nothing on the device or in the vault
// is changed. The result is kept per device; backup.ts tells the user when it
// is bad and keeps every dated copy until it is good again.
import type { App } from 'obsidian';
import { localGet, localSet } from './local-store.ts';
import { exportBundle, withImported } from './migrate.ts';
import type { Runtime } from './runtime.ts';

const CHECK_KEY = 'allotr-backup-check';
/** A good result stands for this long, however much the ledger changes. */
const CHECK_EVERY_MS = 24 * 60 * 60 * 1000;

export interface BackupCheck {
  at: number;
  /** The plugin version that checked: another one may read the export differently. */
  version: string;
  /** The hash of the export that was checked. */
  sha256: string;
  /** Why it could not be restored; null when it could. */
  problem: string | null;
}

export function lastCheck(app: App): BackupCheck | null {
  try {
    const value = JSON.parse(localGet(app, CHECK_KEY) ?? 'null') as unknown;
    if (typeof value !== 'object' || value === null) return null;
    const { at, version, sha256, problem } = value as Partial<BackupCheck>;
    if (
      typeof at !== 'number' ||
      typeof version !== 'string' ||
      typeof sha256 !== 'string'
    )
      return null;
    return {
      at,
      version,
      sha256,
      problem: typeof problem === 'string' ? problem : null,
    };
  } catch {
    return null;
  }
}

export function saveCheck(app: App, check: BackupCheck): void {
  localSet(app, CHECK_KEY, JSON.stringify(check));
}

/** Once a day, after an update, and on every change while the last one failed. */
export function checkDue(
  last: BackupCheck | null,
  now: Pick<BackupCheck, 'at' | 'version' | 'sha256'>,
): boolean {
  if (last === null || last.version !== now.version) return true;
  if (last.sha256 === now.sha256) return false;
  return (
    last.problem !== null ||
    now.at < last.at ||
    now.at - last.at >= CHECK_EVERY_MS
  );
}

const LISTS = [
  'accounts',
  'transactions',
  'bills',
  'pools',
  'budgets',
  'goals',
  'reconciliations',
] as const;

/** How many of each list a bundle holds. */
function sizes(text: string): number[] {
  const bundle = JSON.parse(text) as Record<string, unknown>;
  return LISTS.map((key) => {
    const list = bundle[key];
    return Array.isArray(list) ? list.length : 0;
  });
}

/** Every account's balance, in no particular order: names can gain a suffix on the way. */
async function balances(runtime: Runtime): Promise<string> {
  const response = await runtime.fetch('/v1/accounts?includeArchived=true', {
    headers: { 'x-allotr-client': 'web', accept: 'application/json' },
  });
  if (!response.ok)
    throw new Error(`the accounts could not be read (${response.status})`);
  const { accounts } = (await response.json()) as {
    accounts: { balance: { amountMinor: number; currency: string } }[];
  };
  return accounts
    .map((a) => `${a.balance.currency} ${a.balance.amountMinor}`)
    .sort()
    .join(', ');
}

/**
 * Restores `text`, the live ledger's export, into a throwaway database.
 * Resolves to what is wrong, null when nothing is, or 'changed' when the
 * ledger moved on meanwhile and the comparison would mean nothing.
 */
export async function restoreProblem(
  text: string,
  live: Runtime,
): Promise<{ problem: string | null } | 'changed'> {
  const expected = await balances(live);
  if ((await exportBundle(live)) !== text) return 'changed';
  const outcome = await withImported(text, async (fresh) => {
    if ((await balances(fresh)) !== expected)
      return 'The restored account balances are different.';
    const before = sizes(text);
    const after = sizes(await exportBundle(fresh));
    const lost = LISTS.filter((_, i) => before[i] !== after[i]);
    return lost.length === 0
      ? null
      : `The restored copy does not have the same number of: ${lost.join(', ')}.`;
  });
  return { problem: outcome.ok ? outcome.value : outcome.message };
}
