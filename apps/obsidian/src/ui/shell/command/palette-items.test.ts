import { money } from '@allotr/shared';
import { describe, expect, it } from 'vitest';
import { navItems, subTabs } from '../../nav-items.ts';
import { filterItems, paletteItems } from './palette-items.ts';
import { NEW_FORM_KINDS } from './store.ts';

const state = { lastLogged: null, hints: true, motion: true, shortcuts: true };
const items = paletteItems(state);
const labels = (query: string) =>
  filterItems(items, query).map((item) => item.label);

describe('paletteItems', () => {
  it('can create everything and go everywhere, each once', () => {
    for (const kind of NEW_FORM_KINDS)
      expect(items.some((item) => item.id === `new-${kind}`)).toBe(true);
    const paths = items.flatMap(({ action }) =>
      action.type === 'go' ? [action.to] : [],
    );
    expect(new Set(paths).size).toBe(paths.length);
    expect(paths).toEqual(
      expect.arrayContaining([
        ...navItems.map((item) => item.to as string),
        ...subTabs.budget.map((tab) => `/budget/${tab}`),
        ...subTabs.settings.map((tab) => `/settings/${tab}`),
        '/accounts/credit',
      ]),
    );
  });

  it('says what a switch would do, and offers undo only after a log', () => {
    const off = paletteItems({ ...state, hints: false });
    const label = (list: typeof items) =>
      list.find((item) => item.id === 'view-hints')?.label;
    expect(label(items)).not.toBe(label(off));
    expect(items.some((item) => item.id === 'undo')).toBe(false);
    const after = paletteItems({
      ...state,
      lastLogged: {
        id: 't',
        amount: money(-840, 'USD'),
        kind: 'expense',
        accountName: 'Main',
        categoryLabel: 'Fun',
      },
    });
    expect(after.find((item) => item.id === 'undo')?.label).toContain('8.40');
  });
});

describe('filterItems', () => {
  it('shows everything for nothing typed', () => {
    expect(filterItems(items, '  ')).toHaveLength(items.length);
  });

  it('needs every word, in any order and case', () => {
    expect(labels('BILLS budget')).toEqual(['budget, bills']);
    expect(labels('zebra')).toEqual([]);
  });

  it('finds an action by another word for it', () => {
    expect(labels('salary')).toContain('log money received');
  });

  it('puts a match at the start of a word first', () => {
    expect(labels('pool')[0]).toBe('budget, pools');
  });

  it('takes signs as text', () => {
    expect(() => filterItems(items, '(*+?[')).not.toThrow();
  });
});
