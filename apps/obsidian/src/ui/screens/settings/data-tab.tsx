import { exportFormatSchema } from '@allotr/shared';
import { Stack, Tile } from '@/components/layout';
import { IconDownload2Line } from '@/generated/icons';
import { t } from '@/messages/t';
import { ImportTile } from './import-tile.tsx';
import { BracketLink, SettingRow } from './setting-parts.tsx';

const formats = exportFormatSchema.options;

function ExportTile() {
  return (
    <Tile
      title={t('settingsData.title')}
      icon={IconDownload2Line}
      bodyClassName="px-0 pb-0"
    >
      {formats.map((format) => (
        <SettingRow
          key={format}
          label={t(`settingsData.export.formats.${format}`)}
          hint={t(`settings.export.${format}.hint`)}
          control={
            <BracketLink
              download
              href={`/v1/export?format=${format}`}
              label={t('settingsData.export.download')}
              accessibleName={t(`settings.export.${format}.label`)}
            />
          }
        />
      ))}
    </Tile>
  );
}

/** Settings, data (docs/ui.md §6): export and import. */
export function DataTab() {
  return (
    <Stack className="min-h-full">
      <ExportTile />
      <ImportTile />
    </Stack>
  );
}
