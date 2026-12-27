import { accentSchema } from '@allotr/shared';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { z } from 'zod';

// Preferences kept on this device only (the configurable-defaults rule).
// Some are painted as attributes on each view's root: src/plugin/mount.tsx
// does it before the first paint, and `paintPrefs` keeps every open view up
// to date after that. Every storage access may throw (private browsing,
// blocked storage), so each is guarded and falls back to the default.

export const DEVICE_PREFS = {
  motion: {
    key: 'allotr.motion',
    schema: z.enum(['system', 'full', 'reduced', 'off']),
    fallback: 'system',
  },
  haptics: {
    key: 'allotr.haptics',
    schema: z.enum(['on', 'off']),
    fallback: 'on',
  },
  celebrations: {
    key: 'allotr.celebrations',
    schema: z.enum(['on', 'off']),
    fallback: 'on',
  },
  density: {
    key: 'allotr.density',
    schema: z.enum(['comfortable', 'compact']),
    fallback: 'compact',
  },
  // The size of one cube in px at the usual root size (docs/ui.md §2.3).
  cube: {
    key: 'allotr.cube',
    schema: z.enum(['7', '8', '9']),
    fallback: '8',
  },
  accent: {
    key: 'allotr.accent',
    schema: accentSchema,
    fallback: 'auto',
  },
  hints: {
    key: 'allotr.hints',
    schema: z.enum(['on', 'off']),
    fallback: 'on',
  },
  // The dashboard's "needs attention" tile: `auto` follows the width
  // (folded under 600 px), a choice made with its toggle sticks.
  attention: {
    key: 'allotr.attention',
    schema: z.enum(['auto', 'open', 'folded']),
    fallback: 'auto',
  },
  // The dashboard's "this cycle": a column a day, or the running total.
  cycleView: {
    key: 'allotr.cycle-view',
    schema: z.enum(['day', 'total']),
    fallback: 'day',
  },
} as const;

export type DevicePref = keyof typeof DEVICE_PREFS;
export type DevicePrefValue<P extends DevicePref> = z.infer<
  (typeof DEVICE_PREFS)[P]['schema']
>;
export type MotionPref = DevicePrefValue<'motion'>;
/** How much motion the app actually uses. */
export type Motion = 'full' | 'reduced' | 'off';

/** Undefined where storage is blocked. */
export function deviceStorage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

export function readPref<P extends DevicePref>(
  pref: P,
  from: Pick<Storage, 'getItem'> | undefined = deviceStorage(),
): DevicePrefValue<P> {
  const { key, schema, fallback } = DEVICE_PREFS[pref];
  try {
    const parsed = schema.safeParse(from?.getItem(key));
    return (parsed.success ? parsed.data : fallback) as DevicePrefValue<P>;
  } catch {
    return fallback as DevicePrefValue<P>;
  }
}

export function writePref<P extends DevicePref>(
  pref: P,
  value: DevicePrefValue<P>,
  to: Pick<Storage, 'setItem' | 'removeItem'> | undefined = deviceStorage(),
): void {
  const { key, fallback } = DEVICE_PREFS[pref];
  try {
    if (value === fallback) to?.removeItem(key);
    else to?.setItem(key, value);
  } catch {
    // The choice lasts for this page.
  }
}

/** The motion setting combined with the device's reduced-motion request. */
export function effectiveMotion(
  pref: MotionPref,
  prefersReduced: boolean,
): Motion {
  if (pref === 'system') return prefersReduced ? 'reduced' : 'full';
  return pref;
}

export type PaintedPrefs = Readonly<{
  [P in 'motion' | 'density' | 'cube' | 'hints']: DevicePrefValue<P>;
}>;

/** The preferences as attributes on a view's root; absent for the defaults. */
export function applyPrefs(
  doc: Readonly<{ documentElement: { dataset: DOMStringMap } }>,
  { motion, density, cube, hints }: PaintedPrefs,
): void {
  const { dataset } = doc.documentElement;
  if (motion === 'system') delete dataset.motion;
  else dataset.motion = motion;
  if (density === 'compact') delete dataset.density;
  else dataset.density = density;
  if (cube === '8') delete dataset.cube;
  else dataset.cube = cube;
  if (hints === 'on') delete dataset.hints;
  else dataset.hints = hints;
}

// Every open view shares one set of choices. Painters run before readers, so
// a component that measures itself after a change sees the new sizes.
const painters = new Set<() => void>();
const readers = new Set<() => void>();
/** Choices storage did not take: they last for this page. */
const unsaved = new Map<DevicePref, string>();

/** The choice in effect. */
export function currentPref<P extends DevicePref>(pref: P): DevicePrefValue<P> {
  return (
    (unsaved.get(pref) as DevicePrefValue<P> | undefined) ?? readPref(pref)
  );
}

export function currentPaintedPrefs(): PaintedPrefs {
  return {
    motion: currentPref('motion'),
    density: currentPref('density'),
    cube: currentPref('cube'),
    hints: currentPref('hints'),
  };
}

/** Stores a choice, then repaints and re-renders every open view. */
export function setPref<P extends DevicePref>(
  pref: P,
  value: DevicePrefValue<P>,
): void {
  unsaved.delete(pref);
  writePref(pref, value);
  if (readPref(pref) !== value) unsaved.set(pref, value);
  for (const paint of painters) paint();
  for (const read of readers) read();
}

/** Keeps a view's root painted; returns how to stop. */
export function paintPrefs(doc: Parameters<typeof applyPrefs>[0]): () => void {
  const paint = () => {
    applyPrefs(doc, currentPaintedPrefs());
  };
  paint();
  painters.add(paint);
  return () => {
    painters.delete(paint);
  };
}

function subscribe(onChange: () => void): () => void {
  readers.add(onChange);
  return () => {
    readers.delete(onChange);
  };
}

const reducedQuery = '(prefers-reduced-motion: reduce)';

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia(reducedQuery).matches;
  } catch {
    return false;
  }
}

/** A device preference as React state, stored and applied on change. */
export function useDevicePref<P extends DevicePref>(
  pref: P,
): [DevicePrefValue<P>, (value: DevicePrefValue<P>) => void] {
  const value = useSyncExternalStore(subscribe, () => currentPref(pref));
  return [
    value,
    (next) => {
      setPref(pref, next);
    },
  ];
}

/** The motion the app uses now, following the device while on System. */
export function useEffectiveMotion(): Motion {
  const [pref] = useDevicePref('motion');
  const [reduced, setReduced] = useState(prefersReducedMotion);
  useEffect(() => {
    let media: MediaQueryList;
    try {
      media = window.matchMedia(reducedQuery);
    } catch {
      return;
    }
    const update = () => {
      setReduced(media.matches);
    };
    media.addEventListener('change', update);
    return () => {
      media.removeEventListener('change', update);
    };
  }, []);
  return effectiveMotion(pref, reduced);
}
