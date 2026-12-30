import {
  slotPaletteTheme,
  THEME_SCHEMES,
  toThemeFileV2,
  type Appearance,
  type CustomThemeView,
  type PaletteTheme,
  type Role,
} from '@allotr/shared';

// The App tab's pure parts (docs/ui.md §6): what a swatch shows, which picks
// need a credit line, and a theme as a downloadable file.

/** The roles a theme's swatch shows on its own canvas, a cube each. */
export const SWATCH_ROLES = [
  'text',
  'text-muted',
  'primary',
  'positive',
  'negative',
  'warning',
  'info',
] as const satisfies readonly Role[];

/** The themes in use that carry a credit, once each. */
export function creditedThemes(
  appearance: Appearance,
  custom: readonly PaletteTheme[],
): PaletteTheme[] {
  return THEME_SCHEMES.map((scheme) =>
    slotPaletteTheme(appearance[scheme], scheme, custom),
  ).filter(
    (theme, at, all) =>
      theme.credit !== undefined &&
      all.findIndex((other) => other.id === theme.id) === at,
  );
}

/** `my-theme.json` from a theme's name. */
export function themeFileName(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `${slug === '' ? 'theme' : slug}.json`;
}

/** The theme file (ADR 0016, v2) as the text a download saves. */
export function themeFileText(theme: CustomThemeView): string {
  return `${JSON.stringify(toThemeFileV2(theme), null, 2)}\n`;
}
