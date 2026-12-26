import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { checkDraft, draftFromFile } from '@/features/themes/draft.ts';
import { handOffDraft } from '@/features/themes/import-handoff.ts';
import {
  importThemeText,
  type ImportResult,
} from '@/features/themes/importers/index.ts';
import { failureText } from '@/features/themes/labels.ts';
import { createTheme, themesQuery } from '@/lib/appearance.ts';
import { describeProblem } from '@/lib/problem.ts';
import { t } from '@/messages/t.ts';

export type ImportRefusal = Readonly<{
  source: string;
  problems: readonly string[];
}>;

/**
 * Importing a theme file (ADR 0016). One theme opens in the
 * editor; a family of flavours is checked and saved at once. Nothing is
 * saved when any flavour has a problem.
 */
export function useThemeImport(userId: string, room: number) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [refused, setRefused] = useState<ImportRefusal | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState('');

  async function accept(source: string, result: ImportResult) {
    if (!result.ok) {
      setRefused({ source, problems: result.problems });
      return;
    }
    const [single] = result.themes;
    if (result.themes.length === 1 && single !== undefined) {
      handOffDraft(draftFromFile(single));
      await navigate({ to: '/settings/themes/new' });
      return;
    }
    const checks = result.themes.map((theme) =>
      checkDraft(draftFromFile(theme)),
    );
    const problems = checks.flatMap((check, at) =>
      check.problems.map(
        ({ path, failure }) =>
          `${result.themes[at]?.name ?? ''} ${path}: ${failureText(failure)}`,
      ),
    );
    const bodies = checks.flatMap((check) =>
      check.body === null ? [] : [check.body],
    );
    if (problems.length > 0 || bodies.length > room) {
      setRefused({
        source,
        problems:
          problems.length > 0
            ? problems
            : [t('settings.appearance.noRoom', { count: bodies.length, room })],
      });
      return;
    }
    try {
      for (const body of bodies) await createTheme(body);
      setDone(
        t('settings.appearance.importedFamily', { count: bodies.length }),
      );
    } catch (error) {
      setRefused({ source, problems: [describeProblem(error).message] });
    } finally {
      await queryClient.invalidateQueries({
        queryKey: themesQuery(userId).queryKey,
      });
    }
  }

  async function run(source: string, read: () => Promise<ImportResult>) {
    setRefused(null);
    setDone('');
    setBusy(true);
    try {
      await accept(source, await read());
    } catch (error) {
      setRefused({ source, problems: [describeProblem(error).message] });
    } finally {
      setBusy(false);
    }
  }

  return {
    refused,
    busy,
    done,
    clearDone: () => {
      setDone('');
    },
    fromFile: (file: File) =>
      run(file.name, async () => importThemeText(await file.text(), file.name)),
  };
}
