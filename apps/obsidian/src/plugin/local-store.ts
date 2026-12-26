// Per-device storage. Obsidian's `loadLocalStorage` is kept outside the vault,
// so unlike the plugin's settings it is never carried to other devices by a
// sync tool. Used for the device id and for dismissed warnings.
import type { App } from 'obsidian';

export function localGet(app: App, key: string): string | null {
  try {
    const value: unknown = app.loadLocalStorage(key);
    return typeof value === 'string' ? value : null;
  } catch {
    return null;
  }
}

export function localSet(app: App, key: string, value: string | null): void {
  try {
    app.saveLocalStorage(key, value);
  } catch {
    // Storage can be unavailable; callers treat a missing value as "not set".
  }
}
