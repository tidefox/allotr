import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { FileTrigger } from 'react-aria-components';
import { Button } from '@/components/buttons';
import { Tile } from '@/components/layout';
import { call } from '@/lib/api';
import { endpoints } from '@/lib/endpoints';
import { allAccountsQuery, ledgerSettingsQuery } from '@/lib/ledger';
import { t } from '@/messages/t';
import { FailureLine, SettingRow } from './setting-parts.tsx';
import { formatDay, toBase64, tooLarge } from './statement-model.ts';
import { StatementSheet, type PickedStatement } from './statement-sheet.tsx';
import { UndoResult } from './statement-undo.tsx';

const importsKey = ['statement-imports'] as const;

function RecentImports() {
  const queryClient = useQueryClient();
  const imports = useQuery({
    queryKey: importsKey,
    queryFn: () => call(endpoints.statementImports),
  });
  const accounts = useQuery(allAccountsQuery);
  const locale = useQuery(ledgerSettingsQuery).data?.locale ?? 'en';
  const undo = useMutation({
    mutationFn: (id: string) =>
      call(endpoints.undoStatementImport, { params: { id } }),
    onSuccess: () => queryClient.invalidateQueries(),
  });
  const rows = imports.data?.imports ?? [];
  if (rows.length === 0 && undo.data === undefined) return null;
  return (
    <div className="border-t-2 py-1">
      {rows.length === 0 ? null : (
        <p className="px-pad text-text-muted">{t('statements.recent')}</p>
      )}
      <ul>
        {rows.map((item) => {
          const name =
            accounts.data?.accounts.find((a) => a.id === item.accountId)
              ?.name ?? '';
          const when = formatDay(
            item.createdAt.slice(0, 10) as Parameters<typeof formatDay>[0],
            locale,
          );
          return (
            <li key={item.id} className="flex items-center gap-2 px-pad py-1">
              <div className="min-w-0 flex-1">
                <p className="truncate">{name}</p>
                <p className="text-text-muted">
                  {when} · {t('statements.entries', { count: item.entries })}
                </p>
              </div>
              <Button
                aria-label={t('statements.undoLabel', { name, when })}
                isDisabled={undo.isPending}
                onPress={() => {
                  undo.mutate(item.id);
                }}
              >
                {t('statements.undo')}
              </Button>
            </li>
          );
        })}
      </ul>
      <div className="px-pad">
        <FailureLine error={undo.error} />
        {undo.data === undefined ? null : <UndoResult result={undo.data} />}
      </div>
    </div>
  );
}

/** Import of a bank statement file into one account (docs/ui.md §6). */
export function StatementTile() {
  const [picked, setPicked] = useState<PickedStatement | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [reading, setReading] = useState(false);

  const choose = (files: FileList | null) => {
    const file = files?.[0];
    if (file === undefined) return;
    setProblem(null);
    if (tooLarge(file.size)) {
      setProblem(t('statements.tooLarge'));
      return;
    }
    setReading(true);
    file.arrayBuffer().then(
      (buffer) => {
        setPicked({
          id: `${file.name}:${String(Date.now())}`,
          name: file.name,
          base64: toBase64(new Uint8Array(buffer)),
        });
        setReading(false);
      },
      () => {
        setProblem(t('statements.unreadable'));
        setReading(false);
      },
    );
  };

  return (
    <Tile
      title={t('statements.title')}
      subtitle={t('statements.subtitle')}
      bodyClassName="px-0"
    >
      <SettingRow label={t('statements.row')} hint={t('statements.rowHint')}>
        <FileTrigger
          acceptedFileTypes={['.csv', '.ofx', '.qfx', '.qif', '.txt']}
          onSelect={choose}
        >
          <Button isDisabled={reading}>{t('statements.choose')}</Button>
        </FileTrigger>
      </SettingRow>
      {problem === null ? null : (
        <p role="alert" className="px-pad text-negative">
          {problem}
        </p>
      )}
      <RecentImports />
      {picked === null ? null : (
        <StatementSheet
          key={picked.id}
          picked={picked}
          onClose={() => {
            setPicked(null);
          }}
        />
      )}
    </Tile>
  );
}
