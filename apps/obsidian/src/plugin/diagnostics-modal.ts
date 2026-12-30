import { Notice, type App } from 'obsidian';
import {
  buildReport,
  environment,
  seedBenchmark,
  type SeedResult,
} from './diagnostics.ts';
import { lastCheck } from './backup-check.ts';
import type { LayoutSnapshot } from './layout.ts';
import { AllotrModal } from './modal.ts';
import type { Runtime } from './runtime.ts';

export interface DiagnosticsHost {
  readonly app: App;
  readonly version: string;
  readonly vaultKey: () => string;
  readonly runtimeIfStarted: () => Runtime | null;
  readonly seedResults: SeedResult[];
  readonly bundleNote: string;
  readonly layouts: () => LayoutSnapshot[];
}

export class DiagnosticsModal extends AllotrModal {
  private output!: HTMLPreElement;
  private buttons: HTMLButtonElement[] = [];
  private busy = false;

  constructor(
    app: App,
    private readonly host: DiagnosticsHost,
  ) {
    super(app);
  }

  protected override render(): void {
    const { contentEl } = this;
    const { doc } = contentEl;
    contentEl.createEl('h3', { text: 'Allotr: diagnostics' });
    const row = contentEl.createDiv({ cls: 'allotr-diagnostics-row' });
    contentEl.createEl('p', {
      cls: 'allotr-diagnostics-note',
      text: 'Seed buttons build a made-up ledger in a throwaway in-memory database; your own data is not touched. 50k can take a while and a lot of memory on a phone.',
    });
    this.output = contentEl.createEl('pre', {
      cls: 'allotr-diagnostics-output',
    });
    const add = (label: string, onClick: () => void | Promise<void>) => {
      const b = row.createEl('button', { text: label });
      b.addEventListener('click', () => void onClick());
      this.buttons.push(b);
      return b;
    };
    add('Refresh', () => this.refresh());
    add('Time /v1/today', async () => {
      const runtime = this.host.runtimeIfStarted();
      if (runtime === null)
        return void new Notice('Open the Allotr view first.');
      const result = await runtime.get('/v1/today');
      new Notice(
        `/v1/today: ${Math.round(result.ms)} ms (status ${result.status})`,
      );
      await this.refresh();
    });
    for (const rows of [5000, 50000]) {
      const label = rows === 5000 ? 'Seed 5k' : 'Seed 50k';
      const button = add(label, async () => {
        if (this.busy) return;
        this.busy = true;
        for (const b of this.buttons) b.disabled = true;
        try {
          const result = await seedBenchmark(rows, (text) => {
            button.textContent = text;
          });
          this.host.seedResults.push(result);
        } finally {
          button.textContent = label;
          this.busy = false;
          for (const b of this.buttons) b.disabled = false;
        }
        await this.refresh();
      });
    }
    add('Copy report', async () => {
      const text = await this.report();
      try {
        await doc.win.navigator.clipboard.writeText(text);
        new Notice('Report copied.');
      } catch {
        // Clipboard may be blocked: select the text so it can be copied by hand.
        const range = doc.createRange();
        range.selectNodeContents(this.output);
        const selection = doc.win.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
        new Notice(
          'Could not copy automatically; the report is selected, copy it by hand.',
        );
      }
    });
    void this.refresh();
  }

  private report(): Promise<string> {
    return buildReport({
      env: environment(this.app, this.host.vaultKey()),
      runtime: this.host.runtimeIfStarted(),
      seeds: this.host.seedResults,
      layouts: this.host.layouts(),
      pluginVersion: this.host.version,
      bundleNote: this.host.bundleNote,
      backupCheck: lastCheck(this.app),
    });
  }

  private async refresh(): Promise<void> {
    this.output.textContent = await this.report();
  }
}
