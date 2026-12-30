import {
  PALETTE_THEMES,
  THEME_FAMILIES,
  type PaletteTheme,
  type ThemeScheme,
} from '@allotr/shared';

// The picker's list: one group per theme family, its light flavours beside
// its dark ones, because each of the two slots takes a theme of its scheme.

export type Flavour = Readonly<{
  theme: PaletteTheme;
  /** What tells it from the rest of its family: "Mocha", "Light". */
  name: string;
}>;

export type ThemeGroup = Readonly<{
  id: string;
  name: string;
}> &
  Readonly<Record<ThemeScheme, readonly Flavour[]>>;

/** "Tokyo Night Day" in the family "Tokyo Night" is "Day". */
export function flavourName(name: string, family: string): string {
  const rest = name.startsWith(`${family} `)
    ? name.slice(family.length).trim()
    : name;
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}

/** The shipped themes by family, in picker order. */
export const THEME_GROUPS: readonly ThemeGroup[] = THEME_FAMILIES.map(
  ({ id, name, themes }) => {
    const of = (scheme: ThemeScheme) =>
      PALETTE_THEMES.filter(
        (theme) => theme.scheme === scheme && themes.includes(theme.id),
      ).map((theme) => ({ theme, name: flavourName(theme.name, name) }));
    return { id, name, light: of('light'), dark: of('dark') };
  },
);
