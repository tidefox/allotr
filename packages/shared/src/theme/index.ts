import { z } from 'zod';
import {
  DEFAULT_PALETTE_THEME_ID,
  familyIdSchema,
  themeRolesSchema,
} from './palette-themes.ts';
import { paletteSchema } from './palette.ts';
import {
  customThemeSchema,
  themeIdSchema,
  themeNameSchema,
  themeSchemeSchema,
} from './themes.ts';
import { themeTokensSchema } from './tokens.ts';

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

/**
 * An appearance as it is kept. Values saved before themes had slots hold only
 * the mode; those users had the built-in themes, now Allotr Classic.
 */
export const storedAppearanceSchema = z.object({
  mode: themeModeSchema,
  light: themeIdSchema.default('allotr-classic-light'),
  dark: themeIdSchema.default('allotr-classic-dark'),
});

/** A custom theme as it is kept since theme file v2. */
export const storedThemeV2Schema = z.object({
  id: themeIdSchema,
  version: z.literal(2),
  name: themeNameSchema,
  scheme: themeSchemeSchema,
  family: familyIdSchema.optional(),
  palette: paletteSchema,
  roles: themeRolesSchema.default({}),
  /** The tokens a v1 body sent, returned as they were. */
  tokens: themeTokensSchema.optional(),
});
export type StoredThemeV2 = z.infer<typeof storedThemeV2Schema>;
/** The user's custom themes as they are kept, v1 ones too. */
export const storedThemesSchema = z.array(
  z.union([storedThemeV2Schema, customThemeSchema]),
);
export type StoredTheme = z.infer<typeof storedThemesSchema>[number];

/** What a user gets before choosing: Graphitefox, light and dark. */
export const DEFAULT_APPEARANCE: Appearance = {
  mode: 'system',
  ...DEFAULT_PALETTE_THEME_ID,
};
