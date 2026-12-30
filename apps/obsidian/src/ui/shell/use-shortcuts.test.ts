import { describe, expect, it } from 'vitest';
import {
  adjacentSubTab,
  isHtmlElement,
  isHtmlInput,
  isKeyboardEvent,
} from './use-shortcuts.ts';

describe('adjacentSubTab', () => {
  it('steps from the theme editor as from the app tab', () => {
    expect(adjacentSubTab('/settings/themes/new', 1)).toBe('/settings/data');
  });

  it('steps within a screen', () => {
    expect(adjacentSubTab('/budget/budgets', 1)).toBe('/budget/pools');
    expect(adjacentSubTab('/budget/pools', -1)).toBe('/budget/budgets');
  });

  it('clamps at both ends', () => {
    expect(adjacentSubTab('/budget/budgets', -1)).toBeNull();
    expect(adjacentSubTab('/budget/cover-order', 1)).toBeNull();
  });

  it('treats the bare accounts path as its first sub-tab', () => {
    expect(adjacentSubTab('/accounts', 1)).toBe('/accounts/on-budget');
    expect(adjacentSubTab('/accounts/credit', -1)).toBe('/accounts/off-budget');
    expect(adjacentSubTab('/accounts/on-budget', -1)).toBe('/accounts');
  });

  it('does nothing on screens without sub-tabs', () => {
    expect(adjacentSubTab('/', 1)).toBeNull();
    expect(adjacentSubTab('/transactions', 1)).toBeNull();
  });
});

// Plain objects stand in for another window's DOM: none of them is an
// instance of this realm's classes.
const element = (
  localName: string,
  namespace = 'http://www.w3.org/1999/xhtml',
) =>
  Object.assign(new EventTarget(), {
    localName,
    namespaceURI: namespace,
    closest: () => null,
  });

describe('realm-safe checks', () => {
  it('knows a keyboard event by its key', () => {
    const foreign = Object.assign(new Event('keydown'), { key: 'a' });
    expect(isKeyboardEvent(foreign)).toBe(true);
    // Autofill fires a plain `keydown` event without a key.
    expect(isKeyboardEvent(new Event('keydown'))).toBe(false);
  });

  it('knows an HTML element by its namespace', () => {
    expect(isHtmlElement(element('div'))).toBe(true);
    expect(isHtmlElement(element('svg', 'http://www.w3.org/2000/svg'))).toBe(
      false,
    );
    expect(isHtmlElement(new EventTarget())).toBe(false);
    expect(isHtmlElement(null)).toBe(false);
  });

  it('knows an input by its local name', () => {
    const input = element('input');
    const div = element('div');
    expect(isHtmlElement(input) && isHtmlInput(input)).toBe(true);
    expect(isHtmlElement(div) && isHtmlInput(div)).toBe(false);
  });
});
