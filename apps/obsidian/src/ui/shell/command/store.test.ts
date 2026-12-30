import { money } from '@allotr/shared';
import { blankInput } from '@/features/quick-entry/panel';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  closeNewForm,
  closePalette,
  dismissLogged,
  dropUnfinished,
  dropUnlogged,
  focusCommandLine,
  forgetLogged,
  getCommandState,
  NEW_FORM_KINDS,
  openLogPanel,
  openNewForm,
  openPalette,
  openUnlogged,
  registerCommandInput,
  resetCommandState,
  returnEntry,
  setAsideReturned,
  setIntoAccount,
  setPreview,
  showLogged,
  subscribeCommandState,
} from './store.ts';

beforeEach(resetCommandState);

describe('focusCommandLine', () => {
  it('reports false when no input is mounted', () => {
    expect(focusCommandLine()).toBe(false);
  });

  it('focuses the registered input, until it unmounts', () => {
    const element = { focus: vi.fn() };
    registerCommandInput(element);
    expect(focusCommandLine()).toBe(true);
    expect(element.focus).toHaveBeenCalledOnce();
    registerCommandInput(null);
    expect(focusCommandLine()).toBe(false);
  });
});

describe('new form preset', () => {
  it('keeps a transfer source until the form closes', () => {
    openNewForm('transfer', { fromAccountId: 'acc_2' });
    expect(getCommandState()).toMatchObject({
      newForm: 'transfer',
      newFormPreset: { fromAccountId: 'acc_2' },
    });
    closeNewForm();
    expect(getCommandState().newFormPreset).toEqual({});
  });
});

describe('command state', () => {
  it('keeps the account, result and open form, and tells subscribers', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeCommandState(listener);
    setIntoAccount('acc_1');
    showLogged({
      id: 'tx_1',
      amount: money(-1250, 'USD'),
      kind: 'expense',
      accountName: 'Daily card',
      categoryLabel: 'Food',
    });
    openNewForm('iou');
    expect(getCommandState()).toMatchObject({
      intoAccountId: 'acc_1',
      newForm: 'iou',
      logged: { id: 'tx_1' },
    });
    expect(listener).toHaveBeenCalledTimes(3);
    dismissLogged();
    closeNewForm();
    expect(getCommandState().logged).toBeNull();
    expect(getCommandState().newForm).toBeNull();
    unsubscribe();
    setIntoAccount(null);
    expect(listener).toHaveBeenCalledTimes(5);
  });

  it('does not notify when dismissing nothing', () => {
    const listener = vi.fn();
    subscribeCommandState(listener);
    dismissLogged();
    closeNewForm();
    expect(listener).not.toHaveBeenCalled();
  });

  it('can create seven kinds of thing', () => {
    expect(NEW_FORM_KINDS).toEqual([
      'expense',
      'income',
      'transfer',
      'split',
      'payday',
      'bill',
      'iou',
    ]);
  });
});

describe('the log panel', () => {
  const typed = { ...blankInput, amount: '12' };

  it('keeps an unfinished entry until it is dropped', () => {
    openNewForm('expense');
    closeNewForm(typed);
    expect(getCommandState().unfinished).toBe(typed);
    // Another form in between does not touch it.
    openNewForm('bill');
    closeNewForm();
    expect(getCommandState().unfinished).toBe(typed);
    dropUnfinished();
    expect(getCommandState().unfinished).toBeNull();
  });

  it('forgets it once an entry is logged', () => {
    openNewForm('expense');
    closeNewForm(typed);
    openNewForm('expense');
    closeNewForm();
    expect(getCommandState().unfinished).toBeNull();
  });

  it('leaves a typed line to the command line', () => {
    openLogPanel({ ...typed, kind: 'income' });
    expect(getCommandState()).toMatchObject({
      newForm: 'income',
      panelInput: { amount: '12' },
    });
    closeNewForm(typed);
    expect(getCommandState()).toMatchObject({
      unfinished: null,
      panelInput: null,
    });
  });

  it('shows a preview only while it is open', () => {
    const preview = { before: money(500, 'USD'), after: money(400, 'USD') };
    setPreview(preview);
    expect(getCommandState().preview).toBeNull();
    openNewForm('expense');
    setPreview(preview);
    expect(getCommandState().preview).toEqual(preview);
    closeNewForm();
    expect(getCommandState().preview).toBeNull();
  });
});

describe('the palette', () => {
  it('gives way to a form, and does not open over one', () => {
    openPalette();
    expect(getCommandState().palette).toBe(true);
    openNewForm('expense');
    expect(getCommandState().palette).toBe(false);
    openPalette();
    expect(getCommandState().palette).toBe(false);
    closeNewForm();
    openPalette();
    closePalette();
    expect(getCommandState().palette).toBe(false);
  });

  it('can undo the last entry after its reply is gone, but once', () => {
    showLogged({
      id: 'tx_1',
      amount: money(-1250, 'USD'),
      kind: 'expense',
      accountName: 'Daily card',
      categoryLabel: 'Food',
    });
    dismissLogged();
    expect(getCommandState().lastLogged?.id).toBe('tx_1');
    forgetLogged();
    expect(getCommandState().lastLogged).toBeNull();
  });
});

describe('an entry that could not be logged', () => {
  const refused = { ...blankInput, amount: '3.10', note: 'Corner grocer' };
  const returned = { error: 'No' };
  const next = {
    id: 'tx_2',
    amount: money(-420, 'USD'),
    kind: 'expense',
    accountName: 'Cash',
    categoryLabel: null,
  } as const;

  it('comes straight back when nothing else is open', () => {
    returnEntry(refused, returned);
    expect(getCommandState()).toMatchObject({
      newForm: 'expense',
      panelInput: refused,
      returned,
      unlogged: [],
    });
  });

  it('waits behind an open form, whatever is logged after it', () => {
    openNewForm('expense');
    returnEntry(refused, returned);
    expect(getCommandState()).toMatchObject({ panelInput: null });
    closeNewForm();
    showLogged(next);
    dismissLogged();
    forgetLogged();
    const [waiting] = getCommandState().unlogged;
    expect(waiting).toEqual({ panelInput: refused, returned });
    if (waiting !== undefined) openUnlogged(waiting);
    expect(getCommandState()).toMatchObject({
      newForm: 'expense',
      panelInput: refused,
      returned,
      unlogged: [],
    });
  });

  it('keeps every one of several until it is dealt with', () => {
    openNewForm('expense');
    returnEntry(refused, returned);
    returnEntry({ ...refused, amount: '5' }, { confirm: 'key' });
    const [first] = getCommandState().unlogged;
    if (first !== undefined) dropUnlogged(first);
    expect(
      getCommandState().unlogged.map(({ panelInput }) => panelInput.amount),
    ).toEqual(['5']);
  });

  it('makes way for the next one and waits again', () => {
    returnEntry(refused, returned);
    setAsideReturned({ panelInput: refused, returned });
    expect(getCommandState()).toMatchObject({
      newForm: 'expense',
      panelInput: null,
      returned: null,
      unlogged: [{ panelInput: refused, returned }],
    });
  });
});
