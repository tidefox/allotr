import type {
  CsvAmount,
  CsvMapping,
  DateOrder,
  DecimalMark,
  StatementPreview,
} from '@allotr/shared';
import { Button } from '@/components/buttons';
import { MenuButton, MenuRadioItem } from '@/components/menu';
import { t } from '@/messages/t';
import { withAmountKind } from './statement-model.ts';

// How a file is read: its columns, and what it does not say by itself
// (docs/ui.md §6). The first rows show what each column holds.

function Pick({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string | null;
  options: readonly Readonly<{ id: string; label: string }>[];
  onChange: (id: string) => void;
}) {
  return (
    <MenuButton
      variant="row"
      label={label}
      value={
        options.find((o) => o.id === value)?.label ??
        t('statements.choosePlease')
      }
      selectionMode="single"
      selectedKeys={new Set(value === null ? [] : [value])}
      onSelectionChange={(keys) => {
        const [next] = keys === 'all' ? [] : [...keys];
        if (next !== undefined) onChange(String(next));
      }}
    >
      {options.map((o) => (
        <MenuRadioItem key={o.id} id={o.id} label={o.label} />
      ))}
    </MenuButton>
  );
}

export function StatementColumns({
  preview,
  mapping,
  dateOrder,
  decimalMark,
  onMapping,
  onDateOrder,
  onDecimalMark,
  onContinue,
}: {
  preview: StatementPreview;
  mapping: CsvMapping | null;
  dateOrder: DateOrder | undefined;
  decimalMark: DecimalMark | undefined;
  onMapping: (mapping: CsvMapping) => void;
  onDateOrder: (order: DateOrder) => void;
  onDecimalMark: (mark: DecimalMark) => void;
  onContinue: () => void;
}) {
  const { csv, questions } = preview;
  const askDate = questions.includes('dateOrder');
  const askMark = questions.includes('decimalMark');
  const names = Array.from({ length: csv?.columns ?? 0 }, (_, i) => {
    const header = csv?.header[i] ?? '';
    return header === ''
      ? t('statements.columns.column', { n: i + 1 })
      : header;
  });
  const columns = names.map((label, i) => ({ id: String(i), label }));
  const none = { id: 'none', label: t('statements.columns.none') };
  const column = (
    label: string,
    value: number,
    set: (next: number) => CsvMapping,
  ) => (
    <Pick
      label={label}
      value={String(value)}
      options={columns}
      onChange={(id) => {
        onMapping(set(Number(id)));
      }}
    />
  );

  const amountRows = (amount: CsvAmount, from: CsvMapping) => {
    switch (amount.kind) {
      case 'signed':
        return (
          <>
            {column(t('statements.columns.amount'), amount.column, (next) => ({
              ...from,
              amount: { ...amount, column: next },
            }))}
            <Pick
              label={t('statements.columns.flip')}
              value={from.flip ? 'out' : 'in'}
              options={[
                { id: 'in', label: t('statements.columns.moneyIn') },
                { id: 'out', label: t('statements.columns.moneyOut') },
              ]}
              onChange={(id) => {
                onMapping({ ...from, flip: id === 'out' });
              }}
            />
          </>
        );
      case 'inOut':
        return (
          <>
            {column(t('statements.columns.in'), amount.in, (next) => ({
              ...from,
              amount: { ...amount, in: next },
            }))}
            {column(t('statements.columns.out'), amount.out, (next) => ({
              ...from,
              amount: { ...amount, out: next },
            }))}
          </>
        );
      case 'marker':
        return (
          <>
            {column(t('statements.columns.amount'), amount.column, (next) => ({
              ...from,
              amount: { ...amount, column: next },
            }))}
            {column(
              t('statements.columns.markerColumn'),
              amount.marker,
              (next) => ({ ...from, amount: { ...amount, marker: next } }),
            )}
          </>
        );
    }
  };

  return (
    <div className="flex flex-col gap-2 py-2">
      {csv === null || mapping === null ? null : (
        <>
          <p className="px-pad font-ui text-text-muted">
            {t('statements.columns.intro')}
          </p>
          <div>
            <Pick
              label={t('statements.columns.header')}
              value={mapping.hasHeader ? 'names' : 'data'}
              options={[
                { id: 'names', label: t('statements.columns.headerNames') },
                { id: 'data', label: t('statements.columns.headerData') },
              ]}
              onChange={(id) => {
                onMapping({ ...mapping, hasHeader: id === 'names' });
              }}
            />
            {column(t('statements.columns.date'), mapping.date, (date) => ({
              ...mapping,
              date,
            }))}
            <Pick
              label={t('statements.columns.description')}
              value={
                mapping.description === null
                  ? 'none'
                  : String(mapping.description)
              }
              options={[...columns, none]}
              onChange={(id) => {
                onMapping({
                  ...mapping,
                  description: id === 'none' ? null : Number(id),
                });
              }}
            />
            <Pick
              label={t('statements.columns.amountStyle')}
              value={mapping.amount.kind}
              options={(['signed', 'inOut', 'marker'] as const).map((id) => ({
                id,
                label: t(`statements.columns.${id}`),
              }))}
              onChange={(id) => {
                onMapping(
                  withAmountKind(mapping, id as CsvAmount['kind'], csv.columns),
                );
              }}
            />
            {amountRows(mapping.amount, mapping)}
            <Pick
              label={t('statements.columns.currency')}
              value={
                mapping.currency === null ? 'none' : String(mapping.currency)
              }
              options={[...columns, none]}
              onChange={(id) => {
                onMapping({
                  ...mapping,
                  currency: id === 'none' ? null : Number(id),
                });
              }}
            />
          </div>
        </>
      )}
      {askDate || dateOrder !== undefined ? (
        <div>
          {askDate ? (
            <p className="px-pad font-ui">{t('statements.dateAsk')}</p>
          ) : null}
          <Pick
            label={t('statements.dateOrder')}
            value={dateOrder ?? null}
            options={[
              { id: 'dmy', label: t('statements.dayFirst') },
              { id: 'mdy', label: t('statements.monthFirst') },
            ]}
            onChange={(id) => {
              onDateOrder(id as DateOrder);
            }}
          />
        </div>
      ) : null}
      {askMark || decimalMark !== undefined ? (
        <div>
          {askMark ? (
            <p className="px-pad font-ui">{t('statements.decimalAsk')}</p>
          ) : null}
          <Pick
            label={t('statements.decimalMark')}
            value={decimalMark ?? null}
            options={[
              { id: '.', label: t('statements.dot') },
              { id: ',', label: t('statements.comma') },
            ]}
            onChange={(id) => {
              onDecimalMark(id as DecimalMark);
            }}
          />
        </div>
      ) : null}
      {csv === null ? null : (
        <ul className="flex flex-col gap-2 px-pad">
          {csv.samples.slice(0, 3).map((cells, i) => (
            <li key={i} className="border-t-2 pt-1">
              <p className="text-text-muted">
                {t('statements.columns.sample', { n: i + 1 })}
              </p>
              <dl className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-x-2">
                {names.map((name, c) => (
                  <div key={c} className="contents">
                    <dt className="truncate text-text-muted">{name}</dt>
                    <dd className="break-words">{cells[c] ?? ''}</dd>
                  </div>
                ))}
              </dl>
            </li>
          ))}
        </ul>
      )}
      <ErrorLines preview={preview} />
      <div className="flex justify-end px-pad">
        <Button
          kind="primary"
          isDisabled={askDate || askMark}
          onPress={onContinue}
        >
          {t('statements.columns.continue')}
        </Button>
      </div>
    </div>
  );
}

/** The lines of the file that could not be read, with why. */
export function ErrorLines({ preview }: { preview: StatementPreview }) {
  const { errors, errorCount } = preview;
  if (errorCount === 0) return null;
  return (
    <div className="px-pad">
      <p className="text-negative">
        {t('statements.unreadRows', { count: errorCount })}
      </p>
      <ul className="max-h-40 overflow-y-auto font-ui text-text-muted">
        {errors.map((e) => (
          <li key={`${String(e.line)}:${e.reason}`}>
            {t('statements.line', { n: e.line, reason: e.reason })}
          </li>
        ))}
      </ul>
    </div>
  );
}
