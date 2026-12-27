import { ButtonLink } from '@/components/button-link';
import { exportFormatSchema } from '@allotr/shared';
import { Tile } from '@/components/layout';
import { t } from '@/messages/t';
import { ImportTile } from './import-tile.tsx';
import { Panes, SettingRow } from './setting-parts.tsx';

const formats = exportFormatSchema.options;

function ExportTile() {
  return (
    <Tile title={t('settingsData.title')} primary bodyClassName="px-0">
      {formats.map((format) => (
        <SettingRow
          key={format}
          label={t(`settingsData.export.formats.${format}`)}
          hint={t(`settings.export.${format}.hint`)}
        >
          <ButtonLink
            download
            href={`/v1/export?format=${format}`}
            aria-label={t(`settings.export.${format}.label`)}
          >
            {t('settingsData.export.download')}
          </ButtonLink>
        </SettingRow>
      ))}
    </Tile>
  );
}

/** Settings, data (docs/ui.md §6): export and import. */
export function DataTab() {
  return (
    <Panes>
      <ExportTile />
      <ImportTile />
    </Panes>
  );
}
