import {
  storedAppearanceSchema,
  storedThemesSchema,
  type Appearance,
  type Bundle,
  type StoredTheme,
} from '@allotr/shared';
import type { Db } from './store.ts';

// How the look of the app (FR-W5) is kept: the chosen themes and the user's
// own ones, each one JSON value in user_settings. The API reads and changes
// them; here they go in and out of the bundle as they are stored.

export const appearanceKey = 'appearance';
export const themesKey = 'themes';

export type SavedLook = Readonly<{
  /** Null until the user chooses. */
  appearance: Appearance | null;
  themes: readonly StoredTheme[];
}>;

function parsedJson(text: string | undefined): unknown {
  if (text === undefined) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** A value that no longer parses reads as none, as the API reads it. */
export async function readLook(db: Db, userId: string): Promise<SavedLook> {
  const rows = await db
    .selectFrom('user_settings')
    .select(['key', 'value'])
    .where('user_id', '=', userId)
    .where('key', 'in', [appearanceKey, themesKey])
    .execute();
  const stored = (key: string) =>
    parsedJson(rows.find((row) => row.key === key)?.value);
  return {
    appearance:
      storedAppearanceSchema.safeParse(stored(appearanceKey)).data ?? null,
    themes: storedThemesSchema.safeParse(stored(themesKey)).data ?? [],
  };
}

/**
 * Writes the bundle's look. A slot naming a theme this build does not have
 * shows the default theme, so nothing is refused here.
 */
export async function importLook(
  db: Db,
  userId: string,
  { appearance, themes }: Pick<Bundle, 'appearance' | 'themes'>,
  now: Date,
): Promise<void> {
  const at = now.toISOString();
  for (const [key, data] of [
    [appearanceKey, appearance],
    [themesKey, themes],
  ] as const) {
    if (data === undefined) continue;
    const value = JSON.stringify(data);
    await db
      .insertInto('user_settings')
      .values({ user_id: userId, key, value, updated_at: at })
      .onConflict((oc) =>
        oc.columns(['user_id', 'key']).doUpdateSet({ value, updated_at: at }),
      )
      .execute();
  }
}
