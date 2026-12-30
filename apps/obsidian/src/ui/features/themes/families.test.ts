import { PALETTE_THEMES, ROLES } from '@allotr/shared';
import { describe, expect, it } from 'vitest';
import { flavourName, THEME_GROUPS } from './families.ts';
import { ROLE_GROUPS } from './labels.ts';

describe('flavourName', () => {
  it('drops the name of the family', () => {
    expect(flavourName('Tokyo Night Day', 'Tokyo Night')).toBe('Day');
    expect(flavourName('High contrast light', 'High contrast')).toBe('Light');
  });

  it('keeps a name of its own', () => {
    expect(flavourName('Rosé Pine', 'Rosé Pine')).toBe('Rosé Pine');
    expect(flavourName('Dayfox', 'Nightfox')).toBe('Dayfox');
  });
});

describe('THEME_GROUPS', () => {
  it('lists every shipped theme once, on the side of its scheme', () => {
    const listed = THEME_GROUPS.flatMap(({ light, dark }) => {
      expect(light.every(({ theme }) => theme.scheme === 'light')).toBe(true);
      expect(dark.every(({ theme }) => theme.scheme === 'dark')).toBe(true);
      return [...light, ...dark].map(({ theme }) => theme.id);
    });
    expect([...listed].sort()).toEqual(PALETTE_THEMES.map((t) => t.id).sort());
  });

  it('names no two flavours of a family the same on one side', () => {
    for (const { light, dark } of THEME_GROUPS)
      for (const side of [light, dark])
        expect(new Set(side.map(({ name }) => name)).size).toBe(side.length);
  });
});

describe('ROLE_GROUPS', () => {
  it('lists every role once', () => {
    const listed = ROLE_GROUPS.flatMap(([, roles]) => roles);
    expect([...listed].sort()).toEqual([...ROLES].sort());
  });
});
