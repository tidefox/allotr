import { exportFormatSchema, type ExportFormat } from '@allotr/shared';
import { useMutation } from '@tanstack/react-query';
import { Button } from '@/components/buttons';
import { Tile } from '@/components/layout';
import { fetchFile, saveFile } from '@/lib/save-file';
import { t } from '@/messages/t';
import { ImportTile } from './import-tile.tsx';
import { FailureLine, Panes, SettingRow } from './setting-parts.tsx';
import { StatementTile } from './statement-tile.tsx';

const formats = exportFormatSchema.options;

function ExportTile() {
  const save = useMutation({
    mutationFn: async ({
      format,
      win,
    }: {
      format: ExportFormat;
      win: Window & typeof globalThis;
    }) => saveFile(win, await fetchFile(`/v1/export?format=${format}`)),
  });
  return (
    <Tile title={t('settingsData.title')} primary bodyClassName="px-0">
      {formats.map((format) => (
        <SettingRow
          key={format}
          label={t(`settingsData.export.formats.${format}`)}
          hint={t(`settings.export.${format}.hint`)}
        >
          <Button
            aria-label={t(`settings.export.${format}.label`)}
            isDisabled={save.isPending}
            onPress={({ target }) => {
              save.mutate({
                format,
                win: target.ownerDocument.defaultView ?? window,
              });
            }}
          >
            {t('settingsData.export.download')}
          </Button>
        </SettingRow>
      ))}
      <div className="px-pad">
        <FailureLine error={save.error} />
        {save.data === undefined || save.data === 'cancelled' ? null : (
          <p role="status" className="font-ui text-text-muted">
            {t(`settingsData.export.${save.data}`)}
          </p>
        )}
      </div>
    </Tile>
  );
}

/** Settings, data (docs/ui.md §6): export and import. */
export function DataTab() {
  return (
    <Panes>
      <ExportTile />
      {/* Statements first: they are what a ledger in use imports. */}
      <div className="flex min-w-0 flex-col gap-1">
        <StatementTile />
        <div className="flex-1">
          <ImportTile />
        </div>
      </div>
    </Panes>
  );
}
