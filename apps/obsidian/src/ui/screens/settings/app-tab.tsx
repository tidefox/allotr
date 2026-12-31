import {
  CUSTOM_THEME_LIMIT,
  slotPaletteTheme,
  THEME_MODES,
  type CustomThemeView,
  type PaletteTheme,
} from '@allotr/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { FileTrigger } from 'react-aria-components';
import { ButtonLink } from '@/components/button-link';
import { Button, ToggleGroup } from '@/components/buttons';
import { Tile } from '@/components/layout';
import { Sheet } from '@/components/sheet';
import { useTheme } from '@/components/theme-provider';
import { appearanceQuery, deleteTheme, themesQuery } from '@/lib/appearance';
import {
  DEVICE_PREFS,
  deviceStorage,
  useDevicePref,
  useEffectiveMotion,
} from '@/lib/device-prefs';
import { describeProblem } from '@/lib/problem';
import { saveFile } from '@/lib/save-file';
import { readShortcutsEnabled, saveShortcutsEnabled } from '@/lib/shortcuts';
import { sessionQuery } from '@/lib/session';
import { t } from '@/messages/t';
import { creditedThemes, themeFileName, themeFileText } from './app-model.ts';
import { CheckControl } from './app-parts.tsx';
import { AccentRow } from './accent-row.tsx';
import { Panes, SettingRow } from './setting-parts.tsx';
import { ThemeList } from './theme-list.tsx';
import { useThemeImport } from './use-theme-import.ts';

// Settings, App (docs/ui.md §6): how the interface looks and moves on this
// device, then the palettes. What ADR 0029 plans is one muted line.

function downloadTheme(theme: CustomThemeView, from: Element) {
  void saveFile(from.ownerDocument.defaultView ?? window, {
    name: themeFileName(theme.name),
    blob: new Blob([themeFileText(theme)], { type: 'application/json' }),
  });
}

function DeleteSheet({
  theme,
  userId,
  onClose,
  onDeleted,
}: {
  theme: CustomThemeView | null;
  userId: string;
  onClose: () => void;
  onDeleted: (name: string) => void;
}) {
  const queryClient = useQueryClient();
  const remove = useMutation({
    mutationFn: (id: string) => deleteTheme(id),
    onSuccess: async () => {
      // The server may have moved a slot back to its default.
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: themesQuery(userId).queryKey,
        }),
        queryClient.invalidateQueries({
          queryKey: appearanceQuery(userId).queryKey,
        }),
      ]);
      if (theme !== null) onDeleted(theme.name);
      onClose();
    },
  });
  return (
    <Sheet
      isOpen={theme !== null}
      onOpenChange={(open) => {
        if (!open) {
          remove.reset();
          onClose();
        }
      }}
      title={
        theme === null
          ? ''
          : t('settings.appearance.deleteTitle', { name: theme.name })
      }
    >
      <div className="flex flex-col gap-3 px-pad py-3">
        <p className="font-ui">{t('settings.appearance.deleteBody')}</p>
        {remove.isError ? (
          <p role="alert" className="text-negative">
            {describeProblem(remove.error).message}
          </p>
        ) : null}
        <div className="flex items-center justify-end gap-2">
          <Button onPress={onClose}>{t('settingsApp.themes.cancel')}</Button>
          <Button
            kind="danger"
            isDisabled={remove.isPending}
            onPress={() => {
              if (theme !== null) remove.mutate(theme.id);
            }}
          >
            {remove.isPending
              ? t('settingsApp.themes.deleting')
              : t('settingsApp.themes.confirmDelete')}
          </Button>
        </div>
      </div>
    </Sheet>
  );
}

function PaletteTile({
  userId,
  customThemes,
  customPalettes,
}: {
  userId: string;
  customThemes: readonly CustomThemeView[] | undefined;
  customPalettes: readonly PaletteTheme[];
}) {
  const {
    mode,
    setMode,
    scheme,
    accent,
    setAccent,
    appearance,
    setSlot,
    saveError,
  } = useTheme();
  const custom = customThemes ?? [];
  const full = custom.length >= CUSTOM_THEME_LIMIT;
  const importer = useThemeImport(userId, CUSTOM_THEME_LIMIT - custom.length);
  const [deleting, setDeleting] = useState<CustomThemeView | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const credited = creditedThemes(appearance, customPalettes);
  const inUse = new Set(
    (['light', 'dark'] as const).map(
      (scheme) =>
        slotPaletteTheme(appearance[scheme], scheme, customPalettes).id,
    ),
  );
  return (
    <Tile
      title={t('settingsApp.palette.title')}
      bodyClassName="px-0 pb-0"
      actions={
        full || customThemes === undefined ? null : (
          <>
            <FileTrigger
              acceptedFileTypes={['.json', '.yaml', '.yml', '.toml', '.txt']}
              onSelect={(files) => {
                const file = files?.[0];
                if (file !== undefined) void importer.fromFile(file);
              }}
            >
              <Button isDisabled={importer.busy}>
                {t('settingsApp.themes.import')}
              </Button>
            </FileTrigger>
            <ButtonLink to="/settings/themes/new">
              {t('settingsApp.themes.create')}
            </ButtonLink>
          </>
        )
      }
    >
      <p aria-live="polite" className="sr-only">
        {announcement || importer.done}
      </p>
      <SettingRow label={t('settingsApp.palette.mode')}>
        <ToggleGroup
          label={t('settingsApp.palette.mode')}
          options={THEME_MODES.map((id) => ({
            id,
            label: t(`settingsApp.palette.modes.${id}`),
          }))}
          value={mode}
          onChange={setMode}
        />
      </SettingRow>
      <AccentRow
        accent={accent}
        onChange={setAccent}
        appearance={appearance}
        customPalettes={customPalettes}
        scheme={scheme}
      />
      {saveError ? (
        <p role="status" className="px-pad py-1 text-negative">
          {t('settingsApp.palette.notSaved')}
        </p>
      ) : null}
      <div role="alert" data-testid="import-problems">
        {importer.refused === null ? null : (
          <div className="border-t-2 px-pad py-2">
            <p className="text-negative">
              {t('settings.appearance.importFailed', {
                file: importer.refused.source,
              })}
            </p>
            <ul className="font-ui">
              {importer.refused.problems.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <ThemeList
        inUse={inUse}
        scheme={scheme}
        custom={custom}
        customPalettes={customPalettes}
        onPick={(theme) => {
          setSlot(theme.scheme, theme.id);
        }}
        onDownload={downloadTheme}
        onDelete={(theme) => {
          setAnnouncement('');
          setDeleting(theme);
        }}
      />
      {credited.length === 0 ? null : (
        <ul data-testid="theme-credits" className="border-t-2 px-pad py-1">
          {credited.map((theme) =>
            theme.credit === undefined ? null : (
              <li key={theme.id}>
                <a
                  href={theme.credit.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-6 items-center font-ui text-text-muted underline underline-offset-2"
                >
                  {t('settingsApp.palette.credit', {
                    name: theme.name,
                    author: theme.credit.author,
                    licence: theme.credit.licence,
                  })}
                </a>
              </li>
            ),
          )}
        </ul>
      )}
      {full || customThemes === undefined ? null : (
        <p className="border-t-2 px-pad py-2 font-ui text-text-muted">
          {t('settings.appearance.importHint')}
        </p>
      )}
      <DeleteSheet
        theme={deleting}
        userId={userId}
        onClose={() => {
          setDeleting(null);
        }}
        onDeleted={(name) => {
          setAnnouncement(t('settings.appearance.deleted', { name }));
        }}
      />
    </Tile>
  );
}

function canVibrate(): boolean {
  return typeof navigator !== 'undefined' && 'vibrate' in navigator;
}

function PrefCheck({
  pref,
  label,
  disabled = false,
}: {
  pref: 'hints' | 'haptics' | 'celebrations';
  label: string;
  disabled?: boolean;
}) {
  const [value, setValue] = useDevicePref(pref);
  return (
    <SettingRow label={label}>
      {disabled ? (
        <span className="text-text-muted">
          {t('settingsApp.interface.off')}
        </span>
      ) : (
        <CheckControl
          label={label}
          text={t(`settingsApp.interface.${pref === 'hints' ? 'show' : 'on'}`)}
          checked={value === 'on'}
          onChange={(on) => {
            setValue(on ? 'on' : 'off');
          }}
        />
      )}
    </SettingRow>
  );
}

function InterfaceTile() {
  const [cube, setCube] = useDevicePref('cube');
  const [motion, setMotion] = useDevicePref('motion');
  const [density, setDensity] = useDevicePref('density');
  const [shortcuts, setShortcuts] = useState(() =>
    readShortcutsEnabled(deviceStorage()),
  );
  const still = useEffectiveMotion() !== 'full';
  return (
    <Tile title={t('settingsApp.interface.title')} primary bodyClassName="px-0">
      <SettingRow
        label={t('settingsApp.interface.cube')}
        hint={
          <span className="flex items-center gap-2">
            <span aria-hidden="true" className="size-2 shrink-0 bg-primary" />
            {t('settingsApp.interface.cubeHint')}
          </span>
        }
      >
        <ToggleGroup
          label={t('settingsApp.interface.cube')}
          options={DEVICE_PREFS.cube.schema.options.map((id) => ({
            id,
            label: id,
          }))}
          value={cube}
          onChange={setCube}
        />
      </SettingRow>
      <SettingRow label={t('settingsApp.interface.density')}>
        <ToggleGroup
          label={t('settingsApp.interface.density')}
          options={(['compact', 'comfortable'] as const).map((id) => ({
            id,
            label: t(`settingsApp.interface.densities.${id}`),
          }))}
          value={density}
          onChange={setDensity}
        />
      </SettingRow>
      <SettingRow label={t('settingsApp.interface.motion')}>
        <ToggleGroup
          label={t('settingsApp.interface.motion')}
          options={DEVICE_PREFS.motion.schema.options.map((id) => ({
            id,
            label: t(`settingsApp.interface.motions.${id}`),
          }))}
          value={motion}
          onChange={setMotion}
        />
      </SettingRow>
      <div data-slot="keyboard-settings">
        <PrefCheck pref="hints" label={t('settingsApp.interface.hints')} />
        <SettingRow label={t('settingsApp.interface.shortcuts')}>
          <CheckControl
            label={t('settingsApp.interface.shortcuts')}
            text={t('settingsApp.interface.on')}
            checked={shortcuts}
            onChange={(on) => {
              saveShortcutsEnabled(deviceStorage(), on);
              setShortcuts(on);
            }}
          />
        </SettingRow>
      </div>
      {canVibrate() ? (
        <PrefCheck pref="haptics" label={t('settingsApp.interface.haptics')} />
      ) : null}
      <PrefCheck
        pref="celebrations"
        label={t('settingsApp.interface.celebrations')}
        disabled={still}
      />
      <p className="px-pad pt-2 font-ui text-text-muted">
        {t('settingsApp.planned')}
      </p>
    </Tile>
  );
}

export function AppTab() {
  const { customThemes, customPalettes } = useTheme();
  const session = useQuery(sessionQuery).data;
  return (
    <Panes>
      <InterfaceTile />
      <PaletteTile
        userId={session?.user.id ?? ''}
        customThemes={customThemes}
        customPalettes={customPalettes}
      />
    </Panes>
  );
}
