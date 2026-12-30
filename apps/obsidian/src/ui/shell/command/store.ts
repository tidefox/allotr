import type { Money } from '@allotr/shared';
import { useSyncExternalStore } from 'react';
import type { PanelInput } from '@/features/quick-entry/panel';

// The command line's small shared state, outside React so the keyboard map,
// the log panel, the palette and other screens reach it without prop drilling:
//
//   focusCommandLine()          focuses the input; false when not mounted
//   openNewForm(kind, preset?)  opens the log panel, or the sheet of a kind
//                               that has its own (payday, bill, IOU)
//   openLogPanel(input)         opens the panel filled in, from a typed line
//   openPalette()               opens the command palette
//   showLogged(entry)           the reply line with undo
//   say(note)                   another answer on the reply line

/** What can be created. The first four open the log panel. */
export const NEW_FORM_KINDS = [
  'expense',
  'income',
  'transfer',
  'split',
  'payday',
  'bill',
  'iou',
] as const;
export type NewFormKind = (typeof NEW_FORM_KINDS)[number];

const PANEL_KINDS = ['expense', 'income', 'transfer', 'split'] as const;
export type PanelKind = (typeof PANEL_KINDS)[number];

export function isPanelKind(kind: NewFormKind | null): kind is PanelKind {
  return (PANEL_KINDS as readonly (string | null)[]).includes(kind);
}

/** What the reply line shows after an entry was logged. */
export interface LoggedEntry {
  readonly id: string;
  /** Signed as stored. */
  readonly amount: Money;
  readonly kind: 'expense' | 'income' | 'transfer';
  readonly accountName: string;
  readonly categoryLabel: string | null;
  /** The bill made with it, which an undo takes away too. */
  readonly billId?: string;
}

/** What a form can be opened with. */
export interface NewFormPreset {
  /** A transfer's source account ("transfer from here"). */
  readonly fromAccountId?: string;
  /** An account for an expense or income, instead of the command line's. */
  readonly intoAccountId?: string;
}

/** An answer on the reply line, with a way on when there is one. */
export interface CommandNote {
  readonly text: string;
  readonly action?: { readonly label: string; readonly run: () => void };
  /** A "no" that is remembered, in place of the plain dismiss. */
  readonly decline?: { readonly label: string; readonly run: () => void };
  /** The entry it asks about, so an answer given elsewhere closes it. */
  readonly about?: string;
}

/** What the entry being typed would leave today, from the server's preview. */
export interface EntryPreview {
  readonly before: Money;
  readonly after: Money;
  /** The entry has changed since: the answer to what it says now is due. */
  readonly stale?: boolean;
}

/** Why the panel is back with an entry it had already closed on. */
export interface Returned {
  /** What the API said when the entry was refused. */
  readonly error?: string;
  /** The request that reaches money set aside and asks once more. */
  readonly confirm?: string;
}

/** An entry that was not logged, waiting because another form was open. */
export interface UnloggedEntry {
  readonly panelInput: PanelInput;
  readonly returned: Returned;
}

export interface CommandState {
  /** The account the next entry goes into; null for the usual or last one. */
  readonly intoAccountId: string | null;
  readonly logged: LoggedEntry | null;
  /** The last entry logged here, for undo from the palette. */
  readonly lastLogged: LoggedEntry | null;
  readonly note: CommandNote | null;
  readonly newForm: NewFormKind | null;
  readonly newFormPreset: NewFormPreset;
  /** What the log panel opens with, from a typed line. */
  readonly panelInput: PanelInput | null;
  readonly returned: Returned | null;
  /** Oldest first. Only opening or dismissing one takes it away. */
  readonly unlogged: readonly UnloggedEntry[];
  /** What was typed in a panel that was closed without logging. */
  readonly unfinished: PanelInput | null;
  readonly preview: EntryPreview | null;
  readonly palette: boolean;
}

interface Focusable {
  focus: () => void;
}

const initial: CommandState = {
  intoAccountId: null,
  logged: null,
  lastLogged: null,
  note: null,
  newForm: null,
  newFormPreset: {},
  panelInput: null,
  returned: null,
  unlogged: [],
  unfinished: null,
  preview: null,
  palette: false,
};

let state: CommandState = initial;
let input: Focusable | null = null;
const listeners = new Set<() => void>();

function update(patch: Partial<CommandState>) {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}

export function getCommandState(): CommandState {
  return state;
}

export function subscribeCommandState(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useCommandState(): CommandState {
  return useSyncExternalStore(subscribeCommandState, getCommandState);
}

export function registerCommandInput(element: Focusable | null): void {
  input = element;
}

/** Focuses the command line input. Returns false when it is not mounted. */
export function focusCommandLine(): boolean {
  if (input === null) return false;
  input.focus();
  return true;
}

export function setIntoAccount(accountId: string | null): void {
  update({ intoAccountId: accountId });
}

export function showLogged(entry: LoggedEntry): void {
  update({ logged: entry, lastLogged: entry, note: null });
}

export function dismissLogged(): void {
  if (state.logged !== null) update({ logged: null });
}

/** The entry was undone: nothing is left to undo. */
export function forgetLogged(): void {
  update({ logged: null, lastLogged: null });
}

export function say(note: CommandNote): void {
  update({ note });
}

export function dismissNote(): void {
  if (state.note !== null) update({ note: null });
}

/** Opens the log panel, or the form of a kind that has its own. */
export function openNewForm(
  kind: NewFormKind,
  preset: NewFormPreset = {},
): void {
  update({
    newForm: kind,
    newFormPreset: preset,
    panelInput: null,
    returned: null,
    palette: false,
  });
}

/** Opens the log panel with what a typed line already says. */
export function openLogPanel(panelInput: PanelInput): void {
  update({
    newForm: panelInput.kind,
    newFormPreset: {},
    panelInput,
    returned: null,
    palette: false,
  });
}

/**
 * Brings back an entry the panel closed on and could not log. When another
 * form is open by now it is not replaced: the entry waits in `unlogged`, which
 * later entries do not touch.
 */
export function returnEntry(panelInput: PanelInput, returned: Returned): void {
  if (state.newForm === null) reopen({ panelInput, returned });
  else update({ unlogged: [...state.unlogged, { panelInput, returned }] });
}

function reopen({ panelInput, returned }: UnloggedEntry): void {
  update({
    newForm: panelInput.kind,
    newFormPreset: {},
    panelInput,
    returned,
    palette: false,
  });
}

/** The entry on hand waits again, and a new one is started in its place. */
export function setAsideReturned(entry: UnloggedEntry): void {
  update({ unlogged: [...state.unlogged, entry] });
  openNewForm('expense');
}

/** Opens the panel with an entry that was waiting. */
export function openUnlogged(entry: UnloggedEntry): void {
  dropUnlogged(entry);
  reopen(entry);
}

/** The user lets an entry that was not logged go. */
export function dropUnlogged(entry: UnloggedEntry): void {
  update({ unlogged: state.unlogged.filter((other) => other !== entry) });
}

/** Closes the form; `unfinished` keeps what was typed for the next time. */
export function closeNewForm(unfinished: PanelInput | null = null): void {
  if (state.newForm === null) return;
  update({
    newForm: null,
    newFormPreset: {},
    panelInput: null,
    returned: null,
    preview: null,
    // A typed line is still in the command line, and the other forms have
    // nothing to do with an entry left unfinished here.
    unfinished:
      isPanelKind(state.newForm) &&
      (state.panelInput === null || state.returned !== null)
        ? unfinished
        : state.unfinished,
  });
}

/** Starts the panel over instead of going on with an unfinished entry. */
export function dropUnfinished(): void {
  if (state.unfinished !== null) update({ unfinished: null });
}

export function setPreview(preview: EntryPreview | null): void {
  // An answer that comes while the panel slides out is of no use any more.
  if (preview !== null && !isPanelKind(state.newForm)) return;
  const same =
    state.preview?.after.amountMinor === preview?.after.amountMinor &&
    state.preview?.before.amountMinor === preview?.before.amountMinor &&
    state.preview?.stale === preview?.stale;
  if (!same) update({ preview });
}

export function openPalette(): void {
  if (state.newForm === null) update({ palette: true });
}

export function closePalette(): void {
  if (state.palette) update({ palette: false });
}

/** Back to the initial state, for tests. */
export function resetCommandState(): void {
  input = null;
  state = initial;
  for (const listener of listeners) listener();
}
