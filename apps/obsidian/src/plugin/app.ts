// Everything the plugin does once it is first used: the database, the views'
// app, saving, backups and device sync. `main.ts` reaches it through one
// dynamic import, so none of this (nor React, Zod, Hono, Kysely, SQLite or
// the CSS) is evaluated while Obsidian starts.
import type { App, TFile } from 'obsidian';
import type { QueryClient } from '@tanstack/react-query';
import { setApiTransport } from '../ui/lib/embed.tsx';
import { indexedDbBlobStore } from './blob-store.ts';
import { DiagnosticsModal } from './diagnostics-modal.ts';
import type { SeedResult } from './diagnostics.ts';
import type { LayoutSnapshot } from './layout.ts';
import { followWindow } from './follow-window.ts';
import { removeAllStyles, useViewStyles } from './head-styles.ts';
import {
  BundlePickerModal,
  countsLine,
  exportBundle,
  freePath,
  importIntoFresh,
  ledgerSize,
  notice,
  ReplaceConfirmModal,
  stamp,
} from './migrate.ts';
import {
  DEVICES_DIR,
  defaultDeviceName,
  DivergenceModal,
  dismiss,
  headsOf,
  readBest,
  readSnapshots,
  RestoreModal,
  VaultBackup,
  type DeviceIdentity,
  type Snapshot,
} from './backup.ts';
import { localGet, localSet } from './local-store.ts';
import {
  listSafetyCopies,
  SafetyCopyModal,
  saveSafetyCopy,
  type SafetyCopy,
} from './safety-copies.ts';
import { ExportOutsideModal } from './share-export.ts';
import { sha256Hex } from '../api/db/sha256.ts';
import { mountAllotr } from './mount.tsx';
import { Runtime } from './runtime.ts';
import { runScheduled } from './scheduler.ts';

/** A change to another device's files is checked this long after the last one, so a sync that delivers several files is read once. */
const WATCH_DEBOUNCE_MS = 3000;
/** The longest the start-up check waits for a view to draw. */
const AFTER_OPEN_MS = 3000;

declare const __BUNDLE_NOTE__: string;

type Replaced = 'done' | 'refused' | 'changed' | 'busy';

/** What this needs of the plugin in `main.ts`, which owns the views. */
export interface AppHost {
  readonly app: App;
  readonly seedResults: SeedResult[];
  viewCount(): number;
  detachViews(): void;
  openView(): Promise<void>;
  layouts(): LayoutSnapshot[];
}

/** The app inside one view. */
export interface ViewMount {
  readonly host: HTMLElement;
  readonly shadow: ShadowRoot;
  layout(): LayoutSnapshot;
  unmount(): void;
}

export class AllotrApp {
  private readonly app: App;
  readonly backup: VaultBackup;
  private runtimePromise: Promise<Runtime> | null = null;
  runtime: Runtime | null = null;
  private disposed = false;
  private key = '';
  private restoreOffered = false;
  private tickRun: Promise<void> | null = null;
  private divergenceOpen = false;
  /** Set while a snapshot is being taken over; checks and imports wait for it. */
  private replacing = false;
  private replaceRun: Promise<Replaced> | null = null;
  private checkRun: Promise<void> | null = null;
  /** Conflicts the dialog was already shown for in this session; the periodic check does not show them again. */
  private readonly asked = new Set<string>();
  private watchTimer: number | undefined;
  private afterTimer: number | undefined;
  private startAfterOpen: (() => Promise<void>) | null = null;

  constructor(private readonly host: AppHost) {
    this.app = host.app;
    this.backup = new VaultBackup(
      this.app,
      () => this.device(),
      __PLUGIN_VERSION__,
    );
  }

  /** Another device's snapshot files changed: check once the changes have settled. */
  watchVault(path: string): void {
    if (!path.startsWith(`${DEVICES_DIR}/`)) return;
    const [id, file] = path.slice(DEVICES_DIR.length + 1).split('/');
    if (
      id === undefined ||
      id === this.deviceId() ||
      (file !== 'device.json' && file !== 'latest.json')
    )
      return;
    window.clearTimeout(this.watchTimer);
    this.watchTimer = window.setTimeout(() => {
      this.checkDevices(false).catch((error: unknown) =>
        console.warn('[allotr] device check failed', error),
      );
    }, WATCH_DEBOUNCE_MS);
  }

  /**
   * The plugin is unloading: saves, backs up to the vault and closes the
   * database (these finish after unload). A replacement of the data that had
   * begun finishes first; a database still opening closes itself.
   */
  dispose(): void {
    this.disposed = true;
    window.clearTimeout(this.watchTimer);
    window.clearTimeout(this.afterTimer);
    setApiTransport(undefined);
    removeAllStyles();
    const replacing = this.replaceRun;
    void (async () => {
      if (replacing !== null) await replacing.catch(() => undefined);
      const runtime = this.runtime;
      this.runtime = null;
      this.runtimePromise = null;
      if (runtime === null) return;
      await runtime.flush();
      if (!this.backup.isChecked) await this.checkBeforeClosing(runtime);
      await this.backup.flushPending();
      this.backup.detach();
      await runtime.close();
    })();
  }

  /**
   * Closing before the first device check ran: looks without asking or taking
   * anything over, and lets this device write only when there is no news.
   */
  private async checkBeforeClosing(runtime: Runtime): Promise<void> {
    try {
      if ((await this.backup.classify(runtime)).kind !== 'none') return;
    } catch (error) {
      console.warn('[allotr] device check failed', error);
    }
    this.backup.firstCheckDone();
  }

  /**
   * Best-effort save when the app goes to the background or closes; the vault
   * backup follows the save, after the first device check has run.
   */
  flush(): void {
    const runtime = this.runtime;
    if (runtime === null) return;
    void runtime.flush().then(async () => {
      if (!this.backup.isChecked) await this.startAfterOpen?.();
      await this.backup.flushPending();
    });
  }

  /** Mounts the app into a view's element; null when the view is gone by the time the database is open. */
  async mountView(
    el: HTMLElement,
    wanted: () => boolean,
  ): Promise<ViewMount | null> {
    const runtime = await this.getRuntime();
    if (!wanted() || this.disposed) return null;
    const releaseStyles = followWindow(el, useViewStyles);
    try {
      const mounted = mountAllotr(el, runtime);
      return {
        host: mounted.host,
        shadow: mounted.shadow,
        layout: () => mounted.layout(),
        unmount: () => {
          mounted.unmount();
          releaseStyles();
        },
      };
    } catch (error) {
      el.querySelector(':scope > .allotr-host')?.remove();
      releaseStyles();
      throw error;
    }
  }

  openDiagnostics(): void {
    new DiagnosticsModal(this.app, {
      app: this.app,
      version: __PLUGIN_VERSION__,
      vaultKey: () => this.key || this.vaultKey(),
      runtimeIfStarted: () => this.runtime,
      seedResults: this.host.seedResults,
      layouts: () => this.host.layouts(),
      bundleNote: typeof __BUNDLE_NOTE__ === 'string' ? __BUNDLE_NOTE__ : 'dev',
    }).open();
  }

  pickImport(): void {
    new BundlePickerModal(
      this.app,
      (file) => void this.importFile(file),
    ).open();
  }

  /** This device's id: random, kept in Obsidian's local storage so it never syncs with the vault. */
  private deviceId(): string {
    const storageKey = 'allotr-spike-vault-id';
    let id = localGet(this.app, storageKey);
    if (id === null || id === '') {
      id =
        crypto.randomUUID?.() ??
        Math.random().toString(36).slice(2) + Date.now().toString(36);
      localSet(this.app, storageKey, id);
    }
    return id;
  }

  private device(): DeviceIdentity {
    const id = this.deviceId();
    return { id, name: defaultDeviceName(id) };
  }

  /** The vault's key: its name plus the device id. */
  vaultKey(): string {
    this.key = `${this.app.vault.getName()}:${this.deviceId()}`;
    return this.key;
  }

  /** One runtime for the plugin: every open leaf shares it. */
  getRuntime(): Promise<Runtime> {
    // A replacement that had begun at unload still needs its new database.
    if (this.disposed && !this.replacing)
      return Promise.reject(new Error('Allotr was unloaded'));
    this.runtimePromise ??= (async () => {
      try {
        // Read side by side; both are done before the backup is attached, so before anything can save:
        // when this device last wrote is what newer data elsewhere is judged against.
        const [own, opened] = await Promise.allSettled([
          this.backup.loadOwn(),
          Runtime.open({
            store: indexedDbBlobStore(this.vaultKey()),
            log: (m) => console.warn('[allotr]', m),
          }),
        ]);
        if (opened.status === 'rejected') throw opened.reason;
        const runtime = opened.value;
        if (own.status === 'rejected') {
          runtime.discard();
          throw own.reason;
        }
        if (this.disposed && !this.replacing) {
          await runtime.close();
          throw new Error('Allotr was unloaded');
        }
        // An import waits, as the scheduled job does.
        runtime.importHeld = () =>
          this.replacing || this.divergenceOpen || this.backup.isHeld;
        this.runtime = runtime;
        if (!this.disposed) setApiTransport(runtime.fetch);
        this.backup.attach(runtime);
        this.armAfterOpen(runtime);
        return runtime;
      } catch (error) {
        this.runtimePromise = null;
        throw error;
      }
    })();
    return this.runtimePromise;
  }

  /**
   * The start-up check exports and hashes the whole ledger and reads the other
   * devices' files, so with a view waiting it starts once that has drawn its
   * first screen (`firstScreenDrawn`), or after a few seconds if none does.
   * With no view there is nothing to wait for. No vault write goes out before
   * it: `VaultBackup` waits for `firstCheckDone`.
   */
  private armAfterOpen(runtime: Runtime): void {
    let run: Promise<void> | null = null;
    window.clearTimeout(this.afterTimer);
    const start = (): Promise<void> => {
      window.clearTimeout(this.afterTimer);
      if (this.disposed) return Promise.resolve();
      run ??= this.afterOpen(runtime);
      return run;
    };
    this.startAfterOpen = start;
    if (this.host.viewCount() === 0) void start();
    else this.afterTimer = window.setTimeout(() => void start(), AFTER_OPEN_MS);
  }

  firstScreenDrawn(): void {
    void this.startAfterOpen?.();
  }

  /**
   * For an empty ledger, the restore from the vault; otherwise the check for
   * newer data on another device, then the scheduler run (which may save, so
   * it comes last).
   */
  private async afterOpen(runtime: Runtime): Promise<void> {
    try {
      if (await this.restoreIfEmpty(runtime)) return;
      await this.checkDevices(false);
      await this.schedulerTick();
    } catch (error) {
      console.warn('[allotr] start-up check failed', error);
    } finally {
      // A check that failed does not stop this device's backups.
      if (!this.disposed) this.backup.firstCheckDone();
    }
  }

  /**
   * An empty ledger takes the vault's data. When one snapshot holds all the
   * others in its history there is nothing to choose and it is taken without
   * a question; otherwise the user is offered the newest. Returns true when
   * the ledger is empty (whether or not anything was found).
   */
  private async restoreIfEmpty(runtime: Runtime): Promise<boolean> {
    const size = await ledgerSize(runtime);
    if (size.accounts !== 0 || size.entries !== 0) return false;
    if (this.restoreOffered) return true;
    const heads = headsOf(await readSnapshots(this.app));
    const [info] = heads;
    // Asked again: a second look may have started while the files were read.
    if (this.restoreOffered || this.disposed) return true;
    if (info === undefined || runtime !== this.runtime) return true;
    this.restoreOffered = true;
    if (heads.length === 1 && info.trusted) {
      await this.replaceWith(info.text, info.name, info, { quiet: true });
      return true;
    }
    new RestoreModal(
      this.app,
      info,
      () =>
        void (async () => {
          // Restoring takes the newest snapshot on purpose; the older ones are not news afterwards.
          dismiss(this.app, await readSnapshots(this.app));
          await this.replaceWith(info.text, 'the vault backup', info);
        })(),
      () => this.backup.keepOldLatest(),
    ).open();
    return true;
  }

  /**
   * Looks at the other devices' snapshots. One built from exactly what this
   * device holds is taken over silently; one from a device that changed
   * independently is a conflict, which the user is asked about once (the
   * "Check other devices" command asks again). Until the user decides, this
   * device writes nothing to the vault, so it cannot bury the other device's
   * data or make the question disappear by saving first.
   */
  async checkDevices(manual: boolean): Promise<void> {
    while (this.checkRun !== null) await this.checkRun;
    const run = (async () => {
      // Taking a snapshot over can find that this device changed meanwhile: look again, a few times at most.
      for (let round = 0; round < 3; round++)
        if (!(await this.checkOnce(manual))) break;
    })();
    this.checkRun = run;
    try {
      await run;
    } finally {
      this.checkRun = null;
    }
  }

  /** One pass of `checkDevices`; true when this device changed under it and the pass should be repeated. */
  private async checkOnce(manual: boolean): Promise<boolean> {
    const runtime = this.runtime;
    if (
      runtime === null ||
      this.disposed ||
      this.divergenceOpen ||
      this.replacing
    )
      return false;
    if (await this.restoreIfEmpty(runtime)) return false;
    const verdict = await this.backup.classify(runtime);
    if (
      runtime !== this.runtime ||
      this.disposed ||
      this.divergenceOpen ||
      this.replacing
    )
      return false;
    if (verdict.kind === 'none') {
      if (this.backup.isHeld) this.backup.hold(false);
      this.backup.firstCheckDone();
      if (manual)
        notice('No other device has changes this device has not seen.');
      return false;
    }
    const { other } = verdict;
    if (verdict.kind === 'forward') {
      // The verdict is in: taking the other data over writes this device's own first.
      this.backup.firstCheckDone();
      const result = await this.replaceWith(other.text, other.name, other, {
        quiet: true,
        expect: verdict.myHash,
      });
      if (result === 'done' && manual)
        notice(`Allotr took over the newer data from ${other.name}.`);
      return result === 'changed';
    }
    const { mine } = verdict;
    this.backup.hold(true);
    this.backup.firstCheckDone();
    const key = `${other.deviceId}:${other.sha256}`;
    if (!manual && this.asked.has(key)) return false;
    this.asked.add(key);
    this.divergenceOpen = true;
    new DivergenceModal(this.app, other, mine, {
      replace: () =>
        void this.replaceWith(other.text, other.name, other, { quiet: true }),
      keep: () => {
        dismiss(this.app, [other]);
        this.backup.keepMine(other);
        this.backup.hold(false);
      },
      saveBoth: async () => {
        await this.exportToVault('Allotr mine', false);
        const path = freePath(this.app, `Allotr ${other.name} ${stamp()}`);
        await this.app.vault.create(path, other.text);
        notice(
          `Allotr saved both copies to the vault root; ${other.name}'s is ${path}`,
        );
      },
      closed: () => {
        this.divergenceOpen = false;
      },
    }).open();
    return false;
  }

  /** Every 15 minutes: look again for changes from other devices (a conflict already asked about stays held, quietly), then the scheduler. */
  async periodic(): Promise<void> {
    try {
      await this.checkDevices(false);
    } catch (error) {
      console.warn('[allotr] device check failed', error);
    }
    await this.schedulerTick();
  }

  /** Posts the repeating entries that are due and records today's reminders. */
  schedulerTick(): Promise<void> {
    if (this.tickRun !== null) return this.tickRun;
    const run = this.runTick().finally(() => {
      this.tickRun = null;
    });
    this.tickRun = run;
    return run;
  }

  private async runTick(): Promise<void> {
    const runtime = this.runtime;
    if (runtime === null || this.disposed) return;
    try {
      const summary = await runScheduled(
        runtime,
        {
          replacing: this.replacing,
          conflict: this.divergenceOpen || this.backup.isHeld,
        },
        new Date(),
      );
      if (summary.posted + summary.held + summary.reminders === 0) return;
      console.debug('[allotr] scheduled work', summary);
      // Open views show what was posted at once. A run that only recorded
      // reminders changes nothing else, so nothing else is read again.
      await (
        runtime.shared['queryClient'] as QueryClient | undefined
      )?.invalidateQueries(
        summary.posted + summary.held === 0 ? { queryKey: ['reminders'] } : {},
      );
    } catch (error) {
      console.warn('[allotr] scheduled work failed', error);
    }
  }

  /** The "Restore from vault backup" command: with confirm and backup when the ledger has data. */
  async restoreFromBackup(): Promise<void> {
    const info = await readBest(this.app);
    if (info === null) {
      notice('No Allotr backup found in the vault (Allotr/devices).');
      return;
    }
    await this.importText(
      info.text,
      `the vault backup from ${info.name}`,
      info,
    );
  }

  /** The "Restore an earlier copy from this device" command: the copies kept before data was replaced. */
  async restoreFromLocalCopy(): Promise<void> {
    try {
      const copies = await listSafetyCopies(this.vaultKey());
      new SafetyCopyModal(
        this.app,
        copies,
        (copy: SafetyCopy) =>
          void this.importText(
            copy.text,
            `the copy from ${stamp(new Date(copy.savedAt))}`,
          ),
      ).open();
    } catch (error) {
      notice(
        `Allotr could not list the copies on this device: ${String(error)}`,
      );
    }
  }

  /** Writes the ledger as a JSON bundle to the vault root; returns its path. Only for what the user asked to be exported. */
  async exportToVault(stem: string, announce = true): Promise<string | null> {
    try {
      const runtime = await this.getRuntime();
      const path = freePath(this.app, `${stem} ${stamp()}`);
      await this.app.vault.create(path, await exportBundle(runtime));
      if (announce) notice(`Allotr data saved to ${path}`);
      return path;
    } catch (error) {
      notice(`Allotr export failed: ${String(error)}`);
      return null;
    }
  }

  /** Builds the export, then asks for the tap that shares it (see share-export.ts). */
  async exportOutside(): Promise<void> {
    try {
      const runtime = await this.getRuntime();
      const text = await exportBundle(runtime);
      const size = await ledgerSize(runtime);
      new ExportOutsideModal(
        this.app,
        text,
        `allotr-export-${stamp().replace(' ', '-')}.json`,
        `${size.accounts} accounts, ${size.entries} entries`,
        (message) => notice(message, 15000),
      ).open();
    } catch (error) {
      notice(`Allotr export failed: ${String(error)}`);
    }
  }

  async importFile(file: TFile): Promise<void> {
    try {
      await this.importText(await this.app.vault.read(file), file.path);
    } catch (error) {
      notice(`Allotr import failed: ${String(error)}`);
    }
  }

  private async importText(
    text: string,
    name: string,
    from?: Snapshot,
  ): Promise<void> {
    try {
      const runtime = await this.getRuntime();
      const size = await ledgerSize(runtime);
      if (size.accounts === 0 && size.entries === 0)
        await this.replaceWith(text, name, from);
      else
        new ReplaceConfirmModal(
          this.app,
          size,
          () => void this.replaceWith(text, name, from),
        ).open();
    } catch (error) {
      notice(`Allotr import failed: ${String(error)}`);
    }
  }

  /**
   * Imports into a fresh database; only on success does it replace this
   * device's data, and only after a copy of that data is kept on the device
   * (safety-copies.ts). `quiet` is for taking over another device's snapshot,
   * which says nothing when it works. With `expect`, nothing is replaced if this
   * device's data is no longer the one the caller judged ('changed').
   */
  private replaceWith(
    text: string,
    name: string,
    from?: Snapshot,
    opts: { quiet?: boolean; expect?: string } = {},
  ): Promise<Replaced> {
    if (this.disposed) return Promise.resolve('refused');
    if (this.replacing) {
      if (opts.quiet !== true)
        notice('Allotr is already importing. Try again in a moment.');
      return Promise.resolve('busy');
    }
    this.replacing = true;
    const run = this.doReplace(text, name, from, opts);
    this.replaceRun = run;
    return run;
  }

  private async doReplace(
    text: string,
    name: string,
    from: Snapshot | undefined,
    opts: { quiet?: boolean; expect?: string },
  ): Promise<Replaced> {
    try {
      // A scheduled run that had begun finishes first; none starts now.
      await this.tickRun;
      console.debug(`[allotr] importing ${name}`);
      const outcome = await importIntoFresh(text, (m) =>
        console.warn('[allotr]', m),
      );
      if (!outcome.ok) {
        notice(
          `Allotr import refused, nothing changed:\n${outcome.message}`,
          20000,
        );
        return 'refused';
      }
      const old = await this.getRuntime();
      // Nothing can change the data after this: the views go first, then the last save,
      // then the look at what is about to be discarded, which is kept as a copy.
      const reopen = this.host.viewCount() > 0;
      this.host.detachViews();
      await old.flush();
      await this.backup.flushPending();
      const current = await exportBundle(old);
      if (opts.expect !== undefined && sha256Hex(current) !== opts.expect) {
        if (reopen) await this.reopen();
        return 'changed';
      }
      const size = await ledgerSize(old);
      if (size.accounts > 0 || size.entries > 0) {
        try {
          await saveSafetyCopy(this.vaultKey(), {
            reason: `before taking ${name}`,
            ...size,
            text: current,
          });
        } catch (error) {
          notice(
            `Allotr import stopped, nothing changed: this device's data could not be kept as a copy first (${String(error)})`,
            20000,
          );
          if (reopen) await this.reopen();
          return 'refused';
        }
      }
      this.backup.detach();
      await old.close();
      this.runtime = null;
      this.runtimePromise = null;
      setApiTransport(undefined);
      await indexedDbBlobStore(this.vaultKey()).save(outcome.bytes);
      // Before the new runtime starts its start-up check: that snapshot is what this device now holds.
      if (from !== undefined) this.backup.replacedBy(from);
      const fresh = await this.getRuntime();
      if (from !== undefined)
        this.backup.derivedHash(sha256Hex(await exportBundle(fresh)));
      // Data that does not come from a snapshot is the user's explicit choice: it wins over what
      // the other devices hold now, so they fast-forward to it instead of this device reverting.
      if (from === undefined) {
        const others = (await readSnapshots(this.app)).filter(
          (snap) => snap.deviceId !== this.device().id,
        );
        dismiss(this.app, others);
        this.backup.keepOver(others);
      }
      this.backup.hold(false);
      this.backup.schedule();
      if (opts.quiet === true)
        console.debug(
          `[allotr] took over ${name}: ${countsLine(outcome.counts)}`,
        );
      else notice(`Allotr import done: ${countsLine(outcome.counts)}`, 12000);
      if (reopen) await this.reopen();
      return 'done';
    } finally {
      this.replacing = false;
      this.replaceRun = null;
    }
  }

  /** Opens the view again after a replacement, unless the plugin is going. */
  private async reopen(): Promise<void> {
    if (!this.disposed) await this.host.openView();
  }
}
