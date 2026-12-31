import type {
  AccountView,
  CategoryView,
  StatementPreview,
  StatementPreviewRow,
  StatementStatus,
} from '@allotr/shared';
import { useState } from 'react';
import { Amount } from '@/components/amount';
import { Button, ToggleGroup } from '@/components/buttons';
import {
  MenuButton,
  MenuItem,
  MenuSection,
  MenuSeparator,
} from '@/components/menu';
import { cn } from '@/lib/utils';
import { t } from '@/messages/t';
import { ErrorLines } from './statement-columns.tsx';
import {
  formatDay,
  needsCategory,
  uncategorisedGroups,
  type Choice,
} from './statement-model.ts';

// The rows of a statement before anything is written (docs/ui.md §6). A page
// of rows at a time, so a long file stays quick.

const PAGE = 50;

export type Names = Readonly<{
  /** Open accounts a row can be a transfer with. */
  accounts: readonly AccountView[];
  categories: readonly CategoryView[];
  locale: string;
}>;

// Parents before their children, which are set in.
function categoriesOf(names: Names, kind: 'expense' | 'income') {
  const mine = names.categories.filter((c) => c.kind === kind);
  return mine
    .filter((c) => c.parentId === null)
    .flatMap((parent) => [
      { category: parent, child: false },
      ...mine
        .filter((c) => c.parentId === parent.id)
        .map((category) => ({ category, child: true })),
    ]);
}

function categoryItems(
  names: Names,
  kind: 'expense' | 'income',
  onChoose: (choice: Choice) => void,
) {
  return categoriesOf(names, kind).map(({ category, child }) => (
    <MenuItem
      key={category.id}
      id={category.id}
      label={category.name}
      named
      indent={child}
      onAction={() => {
        onChoose({ kind: 'category', categoryId: category.id });
      }}
    />
  ));
}

function stateOf(row: StatementPreviewRow, names: Names): string {
  if (row.action === 'skip') return t('statements.state.skip');
  if (row.action === 'same') return t('statements.state.same');
  if (row.transferAccountId !== null) {
    return t('statements.state.transfer', {
      name:
        names.accounts.find((a) => a.id === row.transferAccountId)?.name ?? '',
    });
  }
  return (
    names.categories.find((c) => c.id === row.categoryId)?.name ??
    t('statements.state.choose')
  );
}

function RowMenu({
  row,
  names,
  onChoose,
}: {
  row: StatementPreviewRow;
  names: Names;
  onChoose: (choice: Choice) => void;
}) {
  const kind = row.amount.amountMinor < 0 ? 'expense' : 'income';
  const probable = row.status === 'logged';
  const offer = row.transferOffer;
  const description =
    row.description === ''
      ? t('statements.needs.noDescription')
      : row.description;
  return (
    <MenuButton
      label={t('statements.decision', { description })}
      labelHidden
      value={stateOf(row, names)}
      title={description}
    >
      {probable ? (
        <>
          <MenuItem
            id="same"
            label={t('statements.menu.same')}
            onAction={() => {
              onChoose({ kind: 'action', action: 'same' });
            }}
          />
          <MenuItem
            id="different"
            label={t('statements.menu.different')}
            onAction={() => {
              onChoose({ kind: 'action', action: 'add' });
            }}
          />
        </>
      ) : null}
      {row.status === 'left-out' && row.action === 'skip' ? (
        <MenuItem
          id="include"
          label={t('statements.menu.include')}
          onAction={() => {
            onChoose({ kind: 'action', action: 'add' });
          }}
        />
      ) : (
        <MenuItem
          id="skip"
          label={t('statements.menu.skip')}
          onAction={() => {
            onChoose({ kind: 'action', action: 'skip' });
          }}
        />
      )}
      <MenuSeparator />
      {names.accounts.length === 0 ? null : (
        <MenuSection title={t('statements.menu.transfer')}>
          {offer === null ? null : (
            <MenuItem
              id="offer"
              label={t('statements.menu.offer', {
                name:
                  names.accounts.find((a) => a.id === offer.accountId)?.name ??
                  '',
                day: formatDay(offer.date, names.locale),
              })}
              onAction={() => {
                onChoose({
                  kind: 'transfer',
                  accountId: offer.accountId,
                  entryId: offer.entryId,
                });
              }}
            />
          )}
          {names.accounts
            .filter((a) => a.id !== offer?.accountId)
            .map((account) => (
              <MenuItem
                key={account.id}
                id={`to:${account.id}`}
                label={account.name}
                named
                onAction={() => {
                  onChoose({ kind: 'transfer', accountId: account.id });
                }}
              />
            ))}
        </MenuSection>
      )}
      <MenuSection title={t('statements.menu.category')}>
        {categoryItems(names, kind, onChoose)}
      </MenuSection>
    </MenuButton>
  );
}

function hintOf(row: StatementPreviewRow, names: Names): string | null {
  if (row.reason !== null) return t(`statements.reasons.${row.reason}`);
  if (row.certain) return t('statements.state.imported');
  if (row.changed) return t('statements.changed');
  if (row.entry !== null) {
    const day = formatDay(row.entry.date, names.locale);
    return row.entry.note === null
      ? t('statements.matchedBare', { day })
      : t('statements.matched', { day, note: row.entry.note });
  }
  if (row.transferOffer !== null && row.transferAccountId === null) {
    const { accountId, date } = row.transferOffer;
    return t('statements.menu.offer', {
      name: names.accounts.find((a) => a.id === accountId)?.name ?? '',
      day: formatDay(date, names.locale),
    });
  }
  return null;
}

function Row({
  row,
  names,
  onChoose,
}: {
  row: StatementPreviewRow;
  names: Names;
  onChoose: (choice: Choice) => void;
}) {
  const hint = hintOf(row, names);
  return (
    <li className="border-t-2 px-pad py-1">
      <div className="flex items-baseline gap-2">
        <span className="min-w-0 flex-1 truncate">
          {row.description === ''
            ? t('statements.needs.noDescription')
            : row.description}
        </span>
        <Amount amount={row.amount} kind="change" locale={names.locale} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <span className="whitespace-nowrap text-text-muted">
          {formatDay(row.date, names.locale)}
        </span>
        {row.includable ? (
          <RowMenu row={row} names={names} onChoose={onChoose} />
        ) : null}
      </div>
      {hint === null ? null : (
        <p
          className={cn(
            'font-ui text-text-muted',
            // A whole sentence, which a narrow row would cut off.
            !row.changed && 'truncate',
          )}
        >
          {hint}
        </p>
      )}
      {row.startsCycle && row.action === 'add' ? (
        <p className="font-ui text-warning">{t('statements.startsCycle')}</p>
      ) : null}
    </li>
  );
}

function NeedsCategory({
  rows,
  names,
  onChoose,
}: {
  rows: readonly StatementPreviewRow[];
  names: Names;
  onChoose: (rows: readonly number[], choice: Choice) => void;
}) {
  const [shown, setShown] = useState(PAGE);
  const groups = uncategorisedGroups(rows);
  if (groups.length === 0) return null;
  const all = (kind: 'expense' | 'income') =>
    rows
      .filter(
        (r) =>
          needsCategory(r) && r.amount.amountMinor < 0 === (kind === 'expense'),
      )
      .map((r) => r.row);
  return (
    <section aria-label={t('statements.needs.title')}>
      <h3 className="px-pad font-semibold">{t('statements.needs.title')}</h3>
      {groups.length < 2 ? null : (
        <div className="flex flex-wrap gap-2 px-pad py-1">
          {(['expense', 'income'] as const).map((kind) => {
            const targets = all(kind);
            if (targets.length === 0) return null;
            const label = t(
              kind === 'expense'
                ? 'statements.needs.allSpending'
                : 'statements.needs.allIncome',
            );
            return (
              <MenuButton key={kind} label={label}>
                {categoryItems(names, kind, (choice) => {
                  onChoose(targets, choice);
                })}
              </MenuButton>
            );
          })}
        </div>
      )}
      <ul>
        {groups.slice(0, shown).map((group) => {
          const description =
            group.description === ''
              ? t('statements.needs.noDescription')
              : group.description;
          return (
            <li key={group.key} className="border-t-2 px-pad py-1">
              <div className="flex items-baseline gap-2">
                <span className="min-w-0 flex-1 truncate">{description}</span>
                <span className="whitespace-nowrap text-text-muted">
                  {t('statements.needs.rows', { count: group.rows.length })}
                </span>
              </div>
              <div className="flex justify-end">
                <MenuButton
                  label={t('statements.needs.category', { description })}
                  labelHidden
                  value={t('statements.state.choose')}
                >
                  {categoryItems(names, group.kind, (choice) => {
                    onChoose(group.rows, choice);
                  })}
                </MenuButton>
              </div>
            </li>
          );
        })}
      </ul>
      {groups.length <= shown ? null : (
        <div className="px-pad py-1">
          <Button
            onPress={() => {
              setShown(shown + PAGE);
            }}
          >
            {t('statements.more', {
              n: Math.min(PAGE, groups.length - shown),
            })}
          </Button>
        </div>
      )}
    </section>
  );
}

function Closing({
  preview,
  names,
}: {
  preview: StatementPreview;
  names: Names;
}) {
  const { closing } = preview;
  if (closing === null) return null;
  const line = (label: string, amount: typeof closing.stated) => (
    <div className="flex justify-between gap-2">
      <dt className="min-w-0 text-text-muted">{label}</dt>
      <dd>
        <Amount amount={amount} locale={names.locale} />
      </dd>
    </div>
  );
  return (
    <dl className="px-pad">
      {line(
        t('statements.closing.stated', {
          day: formatDay(closing.on, names.locale),
        }),
        closing.stated,
      )}
      {line(t('statements.closing.account'), closing.account)}
      {closing.difference.amountMinor === 0 ? (
        <p className="text-text-muted">{t('statements.closing.matches')}</p>
      ) : (
        line(t('statements.closing.difference'), closing.difference)
      )}
    </dl>
  );
}

export function StatementReview({
  preview,
  names,
  onChoose,
}: {
  preview: StatementPreview;
  names: Names;
  onChoose: (rows: readonly number[], choice: Choice) => void;
}) {
  const [group, setGroup] = useState<StatementStatus>('new');
  const [shown, setShown] = useState(PAGE);
  const { counts, rows } = preview;
  const listed = rows.filter((r) => r.status === group);
  return (
    <div className="flex flex-col gap-2 py-2">
      <ErrorLines preview={preview} />
      <Closing preview={preview} names={names} />
      <NeedsCategory rows={rows} names={names} onChoose={onChoose} />
      <ToggleGroup
        label={t('statements.groups.label')}
        className="px-pad"
        value={group}
        onChange={(next) => {
          setGroup(next);
          setShown(PAGE);
        }}
        options={[
          { id: 'new', label: t('statements.groups.new', { n: counts.new }) },
          {
            id: 'logged',
            label: t('statements.groups.logged', { n: counts.logged }),
          },
          {
            id: 'left-out',
            label: t('statements.groups.leftOut', { n: counts.leftOut }),
          },
        ]}
      />
      {listed.length === 0 ? (
        <p className="px-pad text-text-muted">{t('statements.empty')}</p>
      ) : (
        <ul>
          {listed.slice(0, shown).map((row) => (
            <Row
              key={row.row}
              row={row}
              names={names}
              onChoose={(choice) => {
                onChoose([row.row], choice);
              }}
            />
          ))}
        </ul>
      )}
      {listed.length <= shown ? null : (
        <div className="px-pad">
          <Button
            onPress={() => {
              setShown(shown + PAGE);
            }}
          >
            {t('statements.more', {
              n: Math.min(PAGE, listed.length - shown),
            })}
          </Button>
        </div>
      )}
    </div>
  );
}
