// The plugin as Obsidian loads it at every launch, so it does as little as it
// can: the view, the ribbon, the commands and the listeners. Everything else
// is in app.ts, behind one dynamic import, and runs when Allotr is first used.
// Only `obsidian` and light modules may be imported here for their values
// (harness/check-shell.mjs holds the build to that).
import {
  addIcon,
  ItemView,
  Notice,
  Plugin,
  type WorkspaceLeaf,
} from 'obsidian';
import type { AllotrApp, ViewMount } from './app.ts';
import type { VaultBackup } from './backup.ts';
import type { SeedResult } from './diagnostics.ts';
import type { LayoutSnapshot } from './layout.ts';
import { drawn, LoadingScreen, painted } from './loading.ts';
import type { Runtime } from './runtime.ts';

export const VIEW_TYPE = 'allotr-view';
const ICON = 'allotr-wallet';

const WALLET_SVG =
  '<path fill="none" stroke="currentColor" stroke-width="6" stroke-linejoin="round" d="M12 28h72a6 6 0 0 1 6 6v46a6 6 0 0 1-6 6H18a6 6 0 0 1-6-6zM12 28l62-14v14M62 56h28v14H62z"/>';

class AllotrView extends ItemView {
  private mounted: ViewMount | null = null;
  private screen: LoadingScreen | null = null;
  private torn = false;

  constructor(
    leaf: WorkspaceLeaf,
    private readonly plugin: AllotrPlugin,
  ) {
    super(leaf);
  }

  getViewType(): string {
    return VIEW_TYPE;
  }
  getDisplayText(): string {
    return 'Allotr';
  }
  override getIcon(): string {
    return ICON;
  }

  override async onOpen(): Promise<void> {
    const el = this.contentEl;
    el.replaceChildren();
    el.classList.add('allotr-view-content');
    this.plugin.views.add(this);
    this.screen = new LoadingScreen(el);
    // A leaf restored at launch. Obsidian waits for this to return before the
    // layout is ready, so the loading is only queued, never awaited here.
    const { workspace } = this.app;
    if (workspace.layoutReady) await this.start();
    else workspace.onLayoutReady(() => void this.start());
  }

  override async onClose(): Promise<void> {
    this.teardown();
  }

  /** Loads what is not loaded yet and puts the app under the loading screen, which goes once the app has drawn. */
  private async start(): Promise<void> {
    const screen = this.screen;
    if (this.torn || screen === null) return;
    try {
      // The screen is up before the work that holds the main thread.
      await painted(this.contentEl);
      if (this.torn) return;
      const core = await this.plugin.loadApp();
      if (this.torn) return;
      const mounted = await core.mountView(this.contentEl, () => !this.torn);
      if (mounted === null) return;
      this.mounted = mounted;
      void drawn(mounted.shadow).then(async () => {
        if (this.torn) return;
        screen.remove();
        this.screen = null;
        // The uncovered app is painted before the start-up check competes with it.
        await painted(this.contentEl);
        core.firstScreenDrawn();
      });
    } catch (error) {
      if (this.torn) return;
      console.warn('[allotr] could not start', error);
      screen.fail(error, () => void this.start());
    }
  }

  layout(): LayoutSnapshot | null {
    return this.mounted?.layout() ?? null;
  }

  teardown(): void {
    this.torn = true;
    this.screen?.remove();
    this.screen = null;
    this.mounted?.unmount();
    this.mounted = null;
    this.plugin.views.delete(this);
  }
}

export default class AllotrPlugin extends Plugin {
  readonly views = new Set<AllotrView>();
  readonly seedResults: SeedResult[] = [];
  /** How long the first load of app.ts took, for the benchmark. */
  appLoadMs: number | null = null;
  private core: AllotrApp | null = null;
  private loading: Promise<AllotrApp> | null = null;
  private unloaded = false;

  override async onload(): Promise<void> {
    addIcon(ICON, WALLET_SVG);
    this.registerView(VIEW_TYPE, (leaf) => new AllotrView(leaf, this));
    this.addRibbonIcon(ICON, 'Open Allotr', () => void this.openView());
    this.addCommand({
      id: 'open',
      name: 'Open',
      callback: () => void this.openView(),
    });
    this.addAppCommand('diagnostics', 'Diagnostics', (core) =>
      core.openDiagnostics(),
    );
    this.addAppCommand('import-bundle', 'Import export from vault', (core) =>
      core.pickImport(),
    );
    this.addAppCommand('export-bundle', 'Export data to vault', (core) =>
      core.exportToVault('Allotr export'),
    );
    this.addAppCommand(
      'export-outside-vault',
      'Export data outside the vault',
      (core) => core.exportOutside(),
    );
    this.addAppCommand(
      'check-devices',
      'Check other devices for newer data',
      async (core) => {
        await core.getRuntime();
        await core.checkDevices(true);
      },
    );
    this.addAppCommand(
      'restore-local-copy',
      'Restore an earlier copy from this device',
      (core) => core.restoreFromLocalCopy(),
    );
    this.addAppCommand(
      'restore-backup',
      'Restore data from vault backup',
      (core) => core.restoreFromBackup(),
    );
    // The scheduled work (auto-posting, reminders) every 15 minutes while the plugin is loaded.
    this.registerInterval(
      window.setInterval(() => void this.core?.periodic(), 15 * 60 * 1000),
    );
    // Best-effort save when the page goes to the background or closes. Nothing
    // loaded means nothing to save.
    const flush = () => this.core?.flush();
    // The main window's document, not the focused one: it is the one that lives as long as the plugin.
    const mainDocument = window.document;
    this.registerDomEvent(mainDocument, 'visibilitychange', () => {
      if (mainDocument.visibilityState === 'hidden') flush();
    });
    this.registerDomEvent(window, 'pagehide', flush);
    // A sync tool delivering another device's files shows up without waiting for the 15 minutes.
    const watch = (file: { path: string }) => this.core?.watchVault(file.path);
    this.registerEvent(this.app.vault.on('modify', watch));
    // Before the layout is ready, 'create' fires for every file in the vault.
    this.app.workspace.onLayoutReady(() => {
      if (!this.unloaded)
        this.registerEvent(this.app.vault.on('create', watch));
    });
  }

  override onunload(): void {
    this.unloaded = true;
    for (const view of [...this.views]) view.teardown();
    this.core?.dispose();
    this.core = null;
    this.loading = null;
  }

  /** The rest of the plugin: loaded once, on first use. A failure is not remembered, so it can be tried again. */
  loadApp(): Promise<AllotrApp> {
    this.loading ??= (async () => {
      const t0 = performance.now();
      try {
        const { AllotrApp } = await import('./app.ts');
        if (this.unloaded) throw new Error('Allotr was unloaded');
        this.core = new AllotrApp({
          app: this.app,
          seedResults: this.seedResults,
          viewCount: () => this.views.size,
          detachViews: () => {
            for (const view of [...this.views]) view.leaf.detach();
          },
          openView: () => this.openView(),
          layouts: () =>
            [...this.views]
              .map((v) => v.layout())
              .filter((l): l is LayoutSnapshot => l !== null),
        });
        this.appLoadMs = performance.now() - t0;
        return this.core;
      } catch (error) {
        this.loading = null;
        throw error;
      }
    })();
    return this.loading;
  }

  private addAppCommand(
    id: string,
    name: string,
    run: (core: AllotrApp) => unknown,
  ): void {
    this.addCommand({
      id,
      name,
      callback: () =>
        void this.loadApp()
          .then(run)
          .catch((error: unknown) => {
            if (this.unloaded) return;
            console.warn('[allotr] command failed', error);
            new Notice(
              `Allotr could not start. Try again; if it keeps failing, restart Obsidian.\n${String(error)}`,
              15000,
            );
          }),
    });
  }

  async openView(): Promise<void> {
    const { workspace } = this.app;
    const existing = workspace.getLeavesOfType(VIEW_TYPE)[0];
    if (existing !== undefined) {
      await workspace.revealLeaf(existing);
      return;
    }
    const leaf = workspace.getLeaf('tab');
    await leaf.setViewState({ type: VIEW_TYPE, active: true });
    await workspace.revealLeaf(leaf);
  }

  // What the harness scripts reach for. Only `getRuntime` loads anything.

  get runtime(): Runtime | null {
    return this.core?.runtime ?? null;
  }
  get backup(): VaultBackup | undefined {
    return this.core?.backup;
  }
  getRuntime(): Promise<Runtime> {
    return this.loadApp().then((core) => core.getRuntime());
  }
  vaultKey(): string | undefined {
    return this.core?.vaultKey();
  }
  async checkDevices(manual: boolean): Promise<void> {
    await this.core?.checkDevices(manual);
  }
  async periodic(): Promise<void> {
    await this.core?.periodic();
  }
  async schedulerTick(): Promise<void> {
    await this.core?.schedulerTick();
  }
}
