import type {
  CsvMapping,
  DateOrder,
  DecimalMark,
  StatementRequest,
} from '@allotr/shared';
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/buttons';
import { MenuButton, MenuRadioItem } from '@/components/menu';
import { Sheet } from '@/components/sheet';
import { call } from '@/lib/api';
import { endpoints } from '@/lib/endpoints';
import {
  accountsQuery,
  categoriesQuery,
  ledgerSettingsQuery,
} from '@/lib/ledger';
import { t } from '@/messages/t';
import { FailureLine } from './setting-parts.tsx';
import { StatementColumns } from './statement-columns.tsx';
import { choose, type Decisions } from './statement-model.ts';
import { StatementReview } from './statement-review.tsx';
import { UndoResult } from './statement-undo.tsx';

// From a chosen file to an import: the account, how the file is read, the
// review and the result (docs/ui.md §6).

export type PickedStatement = Readonly<{
  /** Names this choice of a file in the query cache. */
  id: string;
  name: string;
  base64: string;
}>;

type Reading = Readonly<{
  mapping?: CsvMapping;
  dateOrder?: DateOrder;
  decimalMark?: DecimalMark;
}>;

export function StatementSheet({
  picked,
  onClose,
}: {
  picked: PickedStatement;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const accounts = useQuery(accountsQuery);
  const categories = useQuery(categoriesQuery);
  const locale = useQuery(ledgerSettingsQuery).data?.locale ?? 'en';
  const [accountId, setAccountId] = useState<string | null>(null);
  const [reading, setReading] = useState<Reading>({});
  const [decisions, setDecisions] = useState<Decisions>({});
  // Whether the user has said the file is read right, or wants to change it.
  const [confirmed, setConfirmed] = useState(false);
  const [editing, setEditing] = useState(false);

  const request = (): StatementRequest => ({
    accountId: accountId ?? '',
    file: picked.base64,
    ...reading,
    decisions: Object.values(decisions),
  });
  const preview = useQuery({
    queryKey: ['statement', picked.id, accountId, reading, decisions],
    queryFn: () => call(endpoints.statementPreview, { body: request() }),
    enabled: accountId !== null,
    placeholderData: keepPreviousData,
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  });
  const commit = useMutation({
    mutationFn: () => call(endpoints.statementCommit, { body: request() }),
    onSuccess: () => queryClient.invalidateQueries(),
  });
  const undo = useMutation({
    mutationFn: (id: string) =>
      call(endpoints.undoStatementImport, { params: { id } }),
    onSuccess: () => queryClient.invalidateQueries(),
  });

  const read = (next: Reading) => {
    setReading({ ...reading, ...next });
    setDecisions({});
    // Changing how the file is read keeps the setup open.
    setEditing(true);
  };

  const data = accountId === null ? undefined : preview.data;
  const open = (accounts.data?.accounts ?? []).filter((a) => !a.archived);
  const account = open.find((a) => a.id === accountId);
  const setup =
    data !== undefined &&
    (editing ||
      data.questions.includes('dateOrder') ||
      data.questions.includes('decimalMark') ||
      (!confirmed && data.csv !== null && !data.csv.remembered));
  const counts = data?.counts;
  const probable =
    data?.rows.some((r) => r.action === 'same' && !r.certain) ?? false;
  const importable = (counts?.toAdd ?? 0) > 0 || probable;
  const result = commit.data;
  // The review and the result start at their top, however far down the
  // step before them was scrolled.
  const top = useRef<HTMLDivElement>(null);
  const done = result !== undefined;
  useEffect(() => {
    top.current?.scrollIntoView({ block: 'nearest' });
  }, [setup, done]);

  return (
    <Sheet
      isOpen
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={
        result === undefined
          ? t('statements.sheetTitle', { name: picked.name })
          : t('statements.doneTitle')
      }
      closeLabel={t('quickEntry.close')}
    >
      <div ref={top} />
      {result !== undefined ? (
        <div className="flex flex-col gap-3 px-pad py-3">
          <div role="status">
            <p>{t('statements.added', { count: result.added })}</p>
            {result.matched === 0 ? null : (
              <p>{t('statements.tied', { count: result.matched })}</p>
            )}
          </div>
          <FailureLine error={undo.error} />
          {undo.data === undefined ? null : <UndoResult result={undo.data} />}
          <div className="flex justify-end gap-2">
            {result.importId === null || undo.data !== undefined ? null : (
              <Button
                isDisabled={undo.isPending}
                onPress={() => {
                  undo.mutate(result.importId ?? '');
                }}
              >
                {t('statements.undo')}
              </Button>
            )}
            <Button kind="primary" onPress={onClose}>
              {t('statements.done')}
            </Button>
          </div>
        </div>
      ) : (
        <>
          <MenuButton
            variant="row"
            label={t('statements.account')}
            value={account?.name ?? t('statements.chooseAccount')}
            selectionMode="single"
            selectedKeys={new Set(accountId === null ? [] : [accountId])}
            onSelectionChange={(keys) => {
              const [next] = keys === 'all' ? [] : [...keys];
              if (next === undefined) return;
              setAccountId(String(next));
              setReading({});
              setDecisions({});
              setConfirmed(false);
              setEditing(false);
              commit.reset();
            }}
          >
            {open.map((a) => (
              <MenuRadioItem key={a.id} id={a.id} label={a.name} named />
            ))}
          </MenuButton>
          {accountId === null ? (
            <p className="px-pad py-2 font-ui text-text-muted">
              {t('statements.accountHint')}
            </p>
          ) : null}
          <div className="px-pad">
            <FailureLine error={preview.error} />
          </div>
          {accountId !== null && preview.isPending ? (
            <p role="status" className="px-pad py-2 text-text-muted">
              {t('statements.reading')}
            </p>
          ) : null}
          {data === undefined || preview.error !== null ? null : setup ? (
            <StatementColumns
              preview={data}
              mapping={reading.mapping ?? data.csv?.mapping ?? null}
              dateOrder={reading.dateOrder}
              decimalMark={reading.decimalMark}
              onMapping={(mapping) => {
                read({ mapping });
              }}
              onDateOrder={(dateOrder) => {
                read({ dateOrder });
              }}
              onDecimalMark={(decimalMark) => {
                read({ decimalMark });
              }}
              onContinue={() => {
                if (data.csv !== null) {
                  setReading({
                    ...reading,
                    mapping: reading.mapping ?? data.csv.mapping,
                  });
                }
                setConfirmed(true);
                setEditing(false);
              }}
            />
          ) : (
            <>
              {data.csv === null ? null : (
                <div className="px-pad">
                  <Button
                    kind="bare"
                    className="px-0"
                    onPress={() => {
                      setEditing(true);
                    }}
                  >
                    {t('statements.columns.change')}
                  </Button>
                </div>
              )}
              <StatementReview
                preview={data}
                names={{
                  accounts: open.filter(
                    (a) =>
                      a.id !== accountId &&
                      a.balance.currency === account?.balance.currency,
                  ),
                  categories: categories.data?.categories ?? [],
                  locale,
                }}
                onChoose={(rows, choice) => {
                  setDecisions(choose(decisions, rows, choice));
                  commit.reset();
                }}
              />
              <div className="sticky bottom-0 flex flex-col gap-1 border-t-2 bg-canvas px-pad py-2">
                <FailureLine error={commit.error} />
                {(counts?.uncategorised ?? 0) === 0 ? null : (
                  <p role="status">
                    {t('statements.needCategory', {
                      count: counts?.uncategorised ?? 0,
                    })}
                  </p>
                )}
                {importable ? null : (
                  <p role="status">{t('statements.nothing')}</p>
                )}
                <div className="flex justify-end gap-2">
                  <Button onPress={onClose}>
                    {importable ? t('statements.cancel') : t('statements.done')}
                  </Button>
                  {importable ? (
                    <Button
                      kind="primary"
                      isDisabled={
                        commit.isPending ||
                        preview.isFetching ||
                        (counts?.uncategorised ?? 0) > 0
                      }
                      onPress={() => {
                        commit.mutate();
                      }}
                    >
                      {commit.isPending
                        ? t('statements.working')
                        : (counts?.toAdd ?? 0) === 0
                          ? t('statements.confirm')
                          : t('statements.submit', {
                              count: counts?.toAdd ?? 0,
                            })}
                    </Button>
                  ) : null}
                </div>
              </div>
            </>
          )}
        </>
      )}
    </Sheet>
  );
}
