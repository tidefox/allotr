import { Modal } from 'obsidian';
import { useModalStyles } from './head-styles.ts';

/** A modal with Allotr's styles in whichever document it is shown in (on mobile that can be its own). */
export abstract class AllotrModal extends Modal {
  private releaseStyles: (() => void) | null = null;

  override onOpen(): void {
    this.releaseStyles = useModalStyles(this.contentEl.doc);
    this.contentEl.replaceChildren();
    this.render();
  }

  override onClose(): void {
    this.contentEl.replaceChildren();
    this.releaseStyles?.();
    this.releaseStyles = null;
  }

  protected abstract render(): void;
}
