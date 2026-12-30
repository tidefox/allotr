import {
  DEFAULT_APPEARANCE,
  type Accent,
  type Appearance,
  type AppearanceBody,
  type CustomThemeView,
  type PaletteTheme,
  type ThemeMode,
  type ThemeScheme,
} from '@allotr/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import {
  appearanceQuery,
  saveAppearance,
  themesQuery,
} from '@/lib/appearance.ts';
import {
  deviceStorage,
  paintPrefs,
  useDevicePref,
} from '@/lib/device-prefs.ts';
import { useEmbed, type ColorSchemeSource } from '@/lib/embed.tsx';
import { sessionQuery } from '@/lib/session.ts';
import {
  applyScheme,
  cacheMode,
  cacheRoles,
  customPaletteThemes,
  readCachedMode,
  readCachedRoles,
  resolveScheme,
  slotRoles,
} from '@/lib/theme-mode.ts';

// Owns the theme for the whole app. Until the ledger's settings load it is
// the mode and role colours cached on this device (the ones mount.tsx already
// painted); then the ledger's copy wins. `system` follows the device while
// the page is open.

type ThemeState = Readonly<{
  mode: ThemeMode;
  setMode: (mode: ThemeMode) => void;
  /** The scheme on screen: the mode, or the device's while on `system`. */
  scheme: ThemeScheme;
  /**
   * The accent picked on this device: `auto`, a hue of the palette or a
   * hex. A theme that sets its own `primary` keeps it.
   */
  accent: Accent;
  setAccent: (accent: Accent) => void;
  /** The account's settings; the defaults while signed out or loading. */
  appearance: Appearance;
  /** Picks the theme for a scheme; ignored while signed out. */
  setSlot: (scheme: ThemeScheme, id: string) => void;
  /** Picks both slots in one save, as a theme family does. */
  setSlots: (slots: Partial<Record<ThemeScheme, string>>) => void;
  /** Undefined until loaded, or while signed out. */
  customThemes: readonly CustomThemeView[] | undefined;
  /** The same themes, resolved for painting and picking. */
  customPalettes: readonly PaletteTheme[];
  saveError: boolean;
}>;

const ThemeContext = createContext<ThemeState | null>(null);

const darkQuery = '(prefers-color-scheme: dark)';

/** The browser's own answer, where no host page supplies one. */
const browserScheme: ColorSchemeSource = {
  prefersDark: () => window.matchMedia(darkQuery).matches,
  subscribe: (onChange) => {
    const query = window.matchMedia(darkQuery);
    query.addEventListener('change', onChange);
    return () => {
      query.removeEventListener('change', onChange);
    };
  },
};

export function ThemeProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const embed = useEmbed();
  const [deviceMode, setDeviceMode] = useState(() =>
    readCachedMode(deviceStorage()),
  );
  const [accent, setAccent] = useDevicePref('accent');
  const [deviceRoles] = useState(() => readCachedRoles(deviceStorage()));
  const { data: session } = useQuery(sessionQuery);
  const userId = session?.user.id;
  const signedIn = userId !== undefined;
  const account = appearanceQuery(userId ?? '');
  const { data: stored } = useQuery({ ...account, enabled: signedIn });
  const { data: customThemes } = useQuery({
    ...themesQuery(userId ?? ''),
    enabled: signedIn,
  });
  const mode = signedIn && stored ? stored.mode : deviceMode;
  const appearance = signedIn && stored ? stored : DEFAULT_APPEARANCE;
  const customPalettes = useMemo(
    () => customPaletteThemes(customThemes ?? []),
    [customThemes],
  );
  // Until the account's themes load, keep the colours already painted.
  const roles = useMemo(
    () =>
      signedIn && stored && customThemes
        ? slotRoles(stored, customPalettes, accent)
        : deviceRoles,
    [signedIn, stored, customThemes, customPalettes, accent, deviceRoles],
  );
  // The user whose last save failed, so the message goes with the account.
  const [failedFor, setFailedFor] = useState<string | null>(null);
  const saveError = signedIn && failedFor === userId;

  // The host page supplies "prefers dark" and the element that carries the
  // theme attributes.
  const device = embed.colorScheme ?? browserScheme;
  const target = embed.themeTarget ?? document;
  const prefersDark = useSyncExternalStore(
    useCallback((onChange) => device.subscribe(onChange), [device]),
    () => device.prefersDark(),
  );
  const scheme = resolveScheme(mode, prefersDark);

  useEffect(() => {
    const storage = deviceStorage();
    cacheMode(storage, mode);
    cacheRoles(storage, roles);
  }, [mode, roles]);
  useLayoutEffect(() => {
    applyScheme(target, scheme, roles[scheme]);
  }, [target, scheme, roles]);
  useLayoutEffect(() => paintPrefs(target), [target]);

  const saves = useRef(0);

  // Only the change is sent: before the account's settings load, the
  // defaults here must not overwrite its slots. The reply is the truth.
  function save(change: AppearanceBody) {
    setDeviceMode(change.mode);
    setFailedFor(null);
    if (userId === undefined) return;
    if (stored)
      queryClient.setQueryData(account.queryKey, {
        mode: change.mode,
        light: change.light ?? stored.light,
        dark: change.dark ?? stored.dark,
      });
    const attempt = ++saves.current;
    saveAppearance(change)
      .then((saved) => {
        // An older reply must not undo a newer choice.
        if (attempt === saves.current)
          queryClient.setQueryData(account.queryKey, saved);
      })
      .catch(() => {
        // The choice still applies on this device.
        setFailedFor(userId);
      });
  }

  function setSlot(scheme: ThemeScheme, id: string) {
    save({ mode, [scheme]: id });
  }

  function setSlots(slots: Partial<Record<ThemeScheme, string>>) {
    save({ mode, ...slots });
  }

  function setMode(next: ThemeMode) {
    save({ mode: next });
  }

  return (
    <ThemeContext
      value={{
        mode,
        setMode,
        scheme,
        accent,
        setAccent,
        appearance,
        setSlot,
        setSlots,
        customThemes: signedIn ? customThemes : undefined,
        customPalettes: signedIn ? customPalettes : [],
        saveError,
      }}
    >
      {children}
    </ThemeContext>
  );
}

export function useTheme(): ThemeState {
  const state = use(ThemeContext);
  if (state === null) throw new Error('useTheme needs a ThemeProvider');
  return state;
}
