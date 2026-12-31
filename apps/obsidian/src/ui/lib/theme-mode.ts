import {
  accentRoles,
  DEFAULT_PALETTE_THEME_ID,
  findPaletteTheme,
  hexColorSchema,
  paletteTheme,
  ROLES,
  slotPaletteTheme,
  THEME_SCHEMES,
  themeModeSchema,
  toThemeFileV2,
  type Accent,
  type Appearance,
  type CustomThemeView,
  type PaletteTheme,
  type Role,
  type ThemeMode,
} from '@allotr/shared';
import { z } from 'zod';

// The theme mode, and the resolved role colours of any slot not on its
// default theme, are cached in localStorage so src/plugin/mount.tsx can paint
// them before the ledger is open; the ledger's copy wins once it is.

export const THEME_MODE_KEY = 'allotr.theme-mode';
export const THEME_ROLES_KEY = 'allotr.theme-roles';
/** The v1 cache of 16 tokens; dropped on the next write. */
export const LEGACY_TOKENS_KEY = 'allotr.theme-tokens';

export type ColorScheme = 'light' | 'dark';
export type RoleColors = Readonly<Record<Role, string>>;

export function resolveScheme(
  mode: ThemeMode,
  prefersDark: boolean,
): ColorScheme {
  if (mode === 'system') return prefersDark ? 'dark' : 'light';
  return mode;
}

export function readCachedMode(
  storage: Pick<Storage, 'getItem'> | undefined,
): ThemeMode {
  try {
    const parsed = themeModeSchema.safeParse(storage?.getItem(THEME_MODE_KEY));
    return parsed.success ? parsed.data : 'system';
  } catch {
    return 'system';
  }
}

export function cacheMode(
  storage: Pick<Storage, 'setItem'> | undefined,
  mode: ThemeMode,
): void {
  try {
    storage?.setItem(THEME_MODE_KEY, mode);
  } catch {
    // Private browsing or blocked storage: the choice lasts for this page.
  }
}

/** A user's custom themes as palette themes, for painting and picking. */
export function customPaletteThemes(
  views: readonly CustomThemeView[],
): PaletteTheme[] {
  return views.map((view) => paletteTheme(view.id, toThemeFileV2(view)));
}

/** Role colours per scheme, only for slots not on their default theme. */
export type SlotRoles = Partial<Record<ColorScheme, RoleColors>>;

const roleColorsSchema = z.strictObject(
  Object.fromEntries(ROLES.map((role) => [role, hexColorSchema])) as Record<
    Role,
    typeof hexColorSchema
  >,
);
// Colours cached before `primary-hover` existed still paint the chosen
// theme until the account loads; the role then follows `primary`.
const cachedColorsSchema = z.preprocess(
  (value) =>
    typeof value === 'object' && value !== null && 'primary' in value
      ? { 'primary-hover': value.primary, ...value }
      : value,
  roleColorsSchema,
);
const slotRolesSchema = z.object({
  light: cachedColorsSchema.optional(),
  dark: cachedColorsSchema.optional(),
});

/**
 * The role colours for each slot of the appearance. A slot on its default
 * theme has none unless an accent is picked: then the accent decides the
 * colours of every slot, except where the theme sets its own `primary`.
 */
export function slotRoles(
  appearance: Appearance,
  custom: readonly PaletteTheme[],
  accent: Accent = 'auto',
): SlotRoles {
  const roles: SlotRoles = {};
  for (const scheme of THEME_SCHEMES) {
    const theme = slotPaletteTheme(appearance[scheme], scheme, custom);
    if (theme.id !== DEFAULT_PALETTE_THEME_ID[scheme] || accent !== 'auto')
      roles[scheme] = accentRoles(theme, accent);
  }
  return roles;
}

export function readCachedRoles(
  storage: Pick<Storage, 'getItem'> | undefined,
): SlotRoles {
  try {
    const raw = storage?.getItem(THEME_ROLES_KEY);
    if (raw === null || raw === undefined) return {};
    const parsed = slotRolesSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return {};
    const roles: SlotRoles = {};
    for (const scheme of THEME_SCHEMES) {
      const value = parsed.data[scheme];
      if (value !== undefined) roles[scheme] = value;
    }
    return roles;
  } catch {
    return {};
  }
}

export function cacheRoles(
  storage: Pick<Storage, 'setItem' | 'removeItem'> | undefined,
  roles: SlotRoles,
): void {
  try {
    storage?.removeItem(LEGACY_TOKENS_KEY);
    if (Object.keys(roles).length === 0) storage?.removeItem(THEME_ROLES_KEY);
    else storage?.setItem(THEME_ROLES_KEY, JSON.stringify(roles));
  } catch {
    // As for the mode: the colours last for this page.
  }
}

/** CSS custom properties that override the stylesheet's default roles. */
export function roleProperties(roles: RoleColors): [string, string][] {
  return ROLES.map((role) => [`--${role}`, roles[role]]);
}

function defaultRoles(scheme: ColorScheme): RoleColors | undefined {
  return findPaletteTheme(DEFAULT_PALETTE_THEME_ID[scheme], [])?.resolved.roles;
}

/**
 * Sets data-theme, the slot's role colours (none for the default theme)
 * and the browser's UI colour.
 */
export function applyScheme(
  doc: Pick<Document, 'documentElement' | 'querySelectorAll'>,
  scheme: ColorScheme,
  roles?: RoleColors,
): void {
  const root = doc.documentElement;
  root.dataset.theme = scheme;
  const own = defaultRoles(scheme);
  // Graphitefox, also under another accent.
  const isDefault =
    roles === undefined ||
    (roles.canvas === own?.canvas &&
      roles['outline-variant'] === own['outline-variant']);
  root.dataset.field = isDefault ? 'lifted' : 'plain';
  for (const role of ROLES) {
    const name = `--${role}`;
    if (roles === undefined) root.style.removeProperty(name);
    else root.style.setProperty(name, roles[role]);
  }
  const canvas = roles?.canvas ?? own?.canvas ?? '#ffffff';
  for (const meta of doc.querySelectorAll('meta[name="theme-color"]')) {
    meta.setAttribute('content', canvas);
  }
}
