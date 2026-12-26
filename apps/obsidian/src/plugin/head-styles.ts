// Styles that have to live in a document's <head>: what does not work inside a
// shadow root, and the few rules for elements outside it (the view's own
// container and the modals). The plugin ships no styles.css, so they are added
// per document (main window, pop-out, a modal's own document), counted, and
// removed when the last user of that document goes or the plugin unloads.
import { fontCss, propertyCss } from 'virtual:css';

const IDS = {
  fonts: 'allotr-spike-fonts',
  properties: 'allotr-spike-properties',
  view: 'allotr-view-styles',
  modal: 'allotr-modal-styles',
  racPressable: 'react-aria-pressable-style',
} as const;

// `!important`: these override Obsidian's own padding and size for view content.
const VIEW_CSS = `
.view-content.allotr-view-content { padding: 0 !important; overflow: hidden !important; height: 100% !important; }
.allotr-start-error { white-space: pre-wrap; padding: 12px; user-select: text; }
`;

const MODAL_CSS = `
.allotr-modal-row { display: flex; gap: 8px; justify-content: flex-end; }
.allotr-modal-row-wrap { flex-wrap: wrap; }
.allotr-modal-list { display: flex; flex-direction: column; gap: 6px; max-height: 50vh; overflow: auto; }
.modal-content .allotr-modal-list button.allotr-modal-item { text-align: left; height: auto; padding: 6px 10px; white-space: normal; }
.allotr-diagnostics-row { display: flex; flex-wrap: wrap; gap: 6px; margin: 8px 0; }
.modal-content .allotr-diagnostics-note { font-size: 11px; opacity: .7; }
.modal-content .allotr-diagnostics-output { white-space: pre-wrap; user-select: text; max-height: 55vh; overflow: auto; font-size: 11px; line-height: 1.35; border: 1px solid var(--background-modifier-border); padding: 8px; }
`;

interface StyleSet {
  readonly users: Map<Document, number>;
  add(doc: Document): void;
  remove(doc: Document): void;
}

function addStyle(doc: Document, id: string, css: string): void {
  // A pop-out window can start with a copy of the main window's head.
  doc.getElementById(id)?.remove();
  const style = doc.createElement('style');
  style.id = id;
  style.textContent = css;
  doc.head.append(style);
}

const viewStyles: StyleSet = {
  users: new Map(),
  add(doc) {
    // @font-face is ignored inside shadow roots. Family names are Allotr's own.
    addStyle(doc, IDS.fonts, fontCss);
    // @property registrations are ignored inside shadow roots too; without them
    // Tailwind's --tw-* defaults are missing and borders/transforms break.
    addStyle(doc, IDS.properties, propertyCss);
    addStyle(doc, IDS.view, VIEW_CSS);
    // React Aria injects an inline <style> unless this element exists; the
    // rule it would add is already part of the app CSS.
    if (doc.getElementById(IDS.racPressable) === null) {
      const marker = doc.createElement('template');
      marker.id = IDS.racPressable;
      doc.head.append(marker);
    }
  },
  remove(doc) {
    for (const id of [IDS.fonts, IDS.properties, IDS.view])
      doc.getElementById(id)?.remove();
    // Only remove the marker if we added it (it is a <template>, ours).
    const marker = doc.getElementById(IDS.racPressable);
    if (marker?.tagName === 'TEMPLATE') marker.remove();
  },
};

const modalStyles: StyleSet = {
  users: new Map(),
  add: (doc) => addStyle(doc, IDS.modal, MODAL_CSS),
  remove: (doc) => doc.getElementById(IDS.modal)?.remove(),
};

/** Returns the release; calling it twice, or after `removeAllStyles`, does nothing. */
function retain(set: StyleSet, doc: Document): () => void {
  const count = set.users.get(doc) ?? 0;
  if (count === 0) set.add(doc);
  set.users.set(doc, count + 1);
  let held = true;
  return () => {
    const left = set.users.get(doc);
    if (!held || left === undefined) return;
    held = false;
    if (left > 1) set.users.set(doc, left - 1);
    else {
      set.users.delete(doc);
      set.remove(doc);
    }
  };
}

export const useViewStyles = (doc: Document): (() => void) =>
  retain(viewStyles, doc);
export const useModalStyles = (doc: Document): (() => void) =>
  retain(modalStyles, doc);

export function removeAllStyles(): void {
  for (const set of [viewStyles, modalStyles]) {
    for (const doc of set.users.keys()) set.remove(doc);
    set.users.clear();
  }
}
