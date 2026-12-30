import { z } from 'zod';
import { DEFAULT_PALETTE_THEME_ID } from './palette-themes.ts';
import { themeIdSchema } from './themes.ts';

export {
  composite,
  contrastRatio,
  hexColorSchema,
  relativeLuminance,
} from './color.ts';
// The v1 contrast pairs (THEME_PAIRS, validateTheme) stay internal: only
// the deprecated v1 theme body is still checked with them.
export {
  CONTRAST_MINIMUM,
  THEME_TOKENS,
  themeTokensSchema,
  type ContrastKind,
  type ThemeToken,
  type ThemeTokens,
} from './tokens.ts';
export { darkTheme, lightTheme } from './builtin.ts';
export {
  importThemeText,
  type ThemeImportKind,
  type ThemeImportRefusal,
  type ThemeImportResult,
} from './import/index.ts';
export { fromOklch, mixOklch, toOklch, type Oklch } from './oklch.ts';
export {
  ACCENT_LIMIT,
  accentNameSchema,
  CANONICAL_HUES,
  completePalette,
  NEUTRAL_SLOTS,
  paletteSchema,
  partialPaletteSchema,
  slotColor,
  type CanonicalHue,
  type NeutralSlot,
  type Palette,
  type PartialPalette,
} from './palette.ts';
export {
  accentRoles,
  accentSchema,
  DEFAULT_ACCENT,
  themeSetsAccent,
  type Accent,
} from './accent.ts';
export {
  DEFAULT_ROLE_MAP,
  effectiveRoleEntry,
  ROLE_SPECS,
  roleEntrySchema,
  ROLES,
  SURFACE_ROLES,
  themeRoleSchema,
  type Role,
  type RoleEntry,
  type RoleKind,
  type RoleMap,
  type RoleSpec,
  type SurfaceRole,
} from './roles.ts';
export {
  anyThemeBodySchema,
  convertV1,
  customThemeViewListSchema,
  customThemeViewSchema,
  DEFAULT_PALETTE_THEME_ID,
  familyIdSchema,
  findPaletteTheme,
  PALETTE_THEMES,
  paletteTheme,
  readThemeFile,
  slotPaletteTheme,
  THEME_FAMILIES,
  THEME_ID_ALIASES,
  themeCreditSchema,
  themeFileV2Schema,
  themeUrlImportBodySchema,
  themeUrlImportSchema,
  type ThemeUrlImportBody,
  type ThemeUrlImportView,
  themeBodyV2Schema,
  themeRolesSchema,
  tokensFromRoles,
  toThemeFileV2,
  toV2,
  type AnyThemeBody,
  type CustomThemeView,
  type PaletteTheme,
  type ThemeBodyV2,
  type ThemeCredit,
  type ThemeFamily,
  type ThemeFileV2,
  type ThemeRoles,
} from './palette-themes.ts';
export {
  describeRoleFailure,
  FIT_STEP,
  resolveTheme,
  type ResolvedTheme,
  type RoleFailure,
  type RoleFit,
  type ThemeInput,
} from './resolve.ts';
export {
  contrastProblems,
  CUSTOM_THEME_LIMIT,
  customThemeListSchema,
  customThemeSchema,
  DEFAULT_THEME_ID,
  describeContrastFailure,
  describeSurface,
  findTheme,
  formatContrastRatio,
  parseThemeFile,
  SHIPPED_THEMES,
  slotTheme,
  THEME_FILE_FORMAT,
  THEME_SCHEMES,
  themeBodySchema,
  themeFileSchema,
  themeIdSchema,
  themeNameSchema,
  themeSchemeSchema,
  toThemeFile,
  type CustomTheme,
  type NamedTheme,
  type ThemeBody,
  type ThemeFile,
  type ThemeProblem,
  type ThemeScheme,
} from './themes.ts';

/** `system` follows the device's light or dark preference. */
export const THEME_MODES = ['light', 'dark', 'system'] as const;
export const themeModeSchema = z.enum(THEME_MODES);
export type ThemeMode = z.infer<typeof themeModeSchema>;

/** A user's mode and the theme for each scheme. */
export const appearanceSchema = z.object({
  mode: themeModeSchema,
  light: themeIdSchema,
  dark: themeIdSchema,
});
export type Appearance = z.infer<typeof appearanceSchema>;

/** A change; a slot left out keeps its theme, as clients before slots do. */
export const appearanceBodySchema = appearanceSchema.partial({
  light: true,
  dark: true,
});
export type AppearanceBody = z.infer<typeof appearanceBodySchema>;

/** What a user gets before choosing: Graphitefox, light and dark. */
export const DEFAULT_APPEARANCE: Appearance = {
  mode: 'system',
  ...DEFAULT_PALETTE_THEME_ID,
};
