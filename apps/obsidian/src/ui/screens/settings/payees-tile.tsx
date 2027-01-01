import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { memo, useState } from 'react';
import type { CategoryView, PayeeView } from '@allotr/shared';
import { Tag } from '@/components/buttons';
import { Tile } from '@/components/layout';
import { MenuButton, MenuItem, MenuSeparator } from '@/components/menu';
import { Row } from '@/components/row';
import { EmptyState } from '@/components/states';
import { categoryOptions } from '@/features/quick-entry/options';
import { IconMore2Line } from '@/generated/icons';
import { allPayeesQuery, categoriesQuery } from '@/lib/ledger';
import {
  deletePayee,
  invalidate,
  payeeQueryKeys,
  updatePayee,
} from '@/lib/settings';
import { t } from '@/messages/t';
import { ChoiceField, TextField } from '../transactions/detail/fields.tsx';
import { EditSheet, Failed, SaveError, useSheet } from './setting-parts.tsx';

const columns = [
  { width: 'minmax(0,1fr)' },
  { width: 'minmax(0,1fr)', from: 'medium' },
  { width: 'var(--h-hit)' },
] as const;

const NO_CATEGORIES: readonly CategoryView[] = [];

type Open = Readonly<{
  sheet: 'rename' | 'categories' | 'merge' | 'delete';
  payee: PayeeView;
}>;

/** One payee. Memoised: opening a sheet leaves the list as it is. */
const PayeeRow = memo(function PayeeRow({
  payee,
  categories,
  alone,
  onShow,
  onArchive,
}: {
  payee: PayeeView;
  categories: readonly CategoryView[];
  /** There is no other payee to merge into. */
  alone: boolean;
  onShow: (open: Open) => void;
  onArchive: (payee: PayeeView) => void;
}) {
  return (
    <div role="listitem">
      <Row
        columns={columns}
        cells={[
          <span key="name" className="flex min-w-0 items-center gap-2">
            <span className="truncate font-ui" title={payee.name}>
              {payee.name}
            </span>
            {payee.archived ? <Tag>{t('settingsPayees.archived')}</Tag> : null}
          </span>,
          <span key="defaults" className="truncate text-text-muted">
            {defaultsOf(payee, categories)}
          </span>,
          <MenuButton
            key="menu"
            variant="icon"
            icon={IconMore2Line}
            label={t('settingsPayees.actionsOf', { name: payee.name })}
            title={payee.name}
          >
            <MenuItem
              id="rename"
              label={t('settingsPayees.menu.rename')}
              onAction={() => {
                onShow({ sheet: 'rename', payee });
              }}
            />
            <MenuItem
              id="categories"
              label={t('settingsPayees.menu.categories')}
              onAction={() => {
                onShow({ sheet: 'categories', payee });
              }}
            />
            <MenuSeparator />
            <MenuItem
              id="merge"
              label={t('settingsPayees.menu.merge')}
              disabled={alone}
              onAction={() => {
                onShow({ sheet: 'merge', payee });
              }}
            />
            <MenuItem
              id="archive"
              label={t(
                `settingsPayees.menu.${payee.archived ? 'restore' : 'archive'}`,
              )}
              onAction={() => {
                onArchive(payee);
              }}
            />
            {payee.inUse ? null : (
              <MenuItem
                id="delete"
                destructive
                label={t('settingsPayees.menu.delete')}
                onAction={() => {
                  onShow({ sheet: 'delete', payee });
                }}
              />
            )}
          </MenuButton>,
        ]}
      />
    </div>
  );
});

/** The payees, beside the categories: who was paid, or who paid. */
export function PayeesTile() {
  const payees = useQuery(allPayeesQuery);
  const categories =
    useQuery(categoriesQuery).data?.categories ?? NO_CATEGORIES;
  const [open, show, close] = useSheet<Open>();
  const queryClient = useQueryClient();
  const archive = useMutation({
    mutationFn: (payee: PayeeView) =>
      updatePayee(payee.id, { archived: !payee.archived }),
    onSettled: () => invalidate(queryClient, payeeQueryKeys),
  });
  const list = payees.data?.payees;
  return (
    <Tile title={t('settingsPayees.title')} bodyClassName="px-0">
      {payees.isError ? (
        <Failed
          retry={() => {
            void payees.refetch();
          }}
        />
      ) : list === undefined ? (
        <p role="status" className="px-pad py-2 text-text-muted">
          {t('settingsMoney.common.loading')}
        </p>
      ) : list.length === 0 ? (
        <EmptyState
          title={t('settingsPayees.none')}
          hint={t('settingsPayees.noneHint')}
        />
      ) : (
        <div role="list" aria-label={t('settingsPayees.title')}>
          {list.map((payee) => (
            <PayeeRow
              key={payee.id}
              payee={payee}
              categories={categories}
              alone={list.length < 2}
              onShow={show}
              onArchive={archive.mutate}
            />
          ))}
        </div>
      )}
      <SaveError error={archive.error} />
      {open === null ? null : (
        <PayeeSheet
          open={open}
          payees={list ?? []}
          categories={categories}
          onClose={close}
        />
      )}
    </Tile>
  );
}

/** The default categories, by name; a dash when there are none. */
function defaultsOf(
  payee: PayeeView,
  categories: readonly CategoryView[],
): string {
  const names = [payee.expenseCategoryId, payee.incomeCategoryId].flatMap(
    (id) => categories.find((c) => c.id === id)?.name ?? [],
  );
  return names.length === 0 ? '—' : names.join(' · ');
}

const NONE = '__none';

function PayeeSheet({
  open,
  payees,
  categories,
  onClose,
}: {
  open: Open;
  payees: readonly PayeeView[];
  categories: readonly CategoryView[];
  onClose: () => void;
}) {
  const { sheet, payee } = open;
  const queryClient = useQueryClient();
  const [name, setName] = useState(payee.name);
  const [expense, setExpense] = useState(payee.expenseCategoryId ?? NONE);
  const [income, setIncome] = useState(payee.incomeCategoryId ?? NONE);
  const [target, setTarget] = useState('');
  const [missing, setMissing] = useState(false);
  const save = useMutation({
    mutationFn: async () => {
      if (sheet === 'rename') await updatePayee(payee.id, { name });
      else if (sheet === 'categories')
        await updatePayee(payee.id, {
          expenseCategoryId: expense === NONE ? null : expense,
          incomeCategoryId: income === NONE ? null : income,
        });
      else await deletePayee(payee.id, sheet === 'merge' ? target : undefined);
    },
    onSuccess: async () => {
      await invalidate(queryClient, payeeQueryKeys);
      onClose();
    },
  });
  const choices = (kind: 'expense' | 'income') => [
    { id: NONE, label: t('settingsPayees.noDefault') },
    ...categoryOptions(categories, kind),
  ];
  return (
    <EditSheet
      title={t(`settingsPayees.sheet.${sheet}`, { name: payee.name })}
      submitLabel={
        sheet === 'merge' || sheet === 'delete'
          ? t(`settingsPayees.menu.${sheet}`)
          : t('settingsMoney.common.save')
      }
      onClose={onClose}
      pending={save.isPending}
      error={save.error}
      onSubmit={() => {
        const wrong =
          (sheet === 'rename' && name.trim() === '') ||
          (sheet === 'merge' && target === '');
        setMissing(wrong);
        if (!wrong) save.mutate();
      }}
    >
      {sheet === 'rename' ? (
        <TextField
          label={t('settingsPayees.name')}
          value={name}
          error={missing ? t('settingsPayees.nameMissing') : undefined}
          onChange={(value) => {
            setName(value);
            setMissing(false);
            if (save.isError) save.reset();
          }}
          autoFocus
        />
      ) : sheet === 'categories' ? (
        <>
          <ChoiceField
            label={t('settingsPayees.expenseCategory')}
            value={expense}
            choices={choices('expense')}
            placeholder={t('settingsPayees.noDefault')}
            onChange={setExpense}
          />
          <ChoiceField
            label={t('settingsPayees.incomeCategory')}
            value={income}
            choices={choices('income')}
            placeholder={t('settingsPayees.noDefault')}
            onChange={setIncome}
          />
        </>
      ) : sheet === 'merge' ? (
        <>
          <p className="font-ui text-text-muted">
            {t('settingsPayees.mergeHint', { name: payee.name })}
          </p>
          <ChoiceField
            label={t('settingsPayees.mergeInto')}
            value={target}
            choices={payees
              .filter((p) => p.id !== payee.id)
              .map((p) => ({ id: p.id, label: p.name }))}
            placeholder={t('settingsPayees.choose')}
            onChange={(id) => {
              setTarget(id);
              setMissing(false);
            }}
            error={missing ? t('settingsPayees.choose') : undefined}
          />
        </>
      ) : (
        <p className="font-ui">{t('settingsPayees.deleteHint')}</p>
      )}
    </EditSheet>
  );
}
