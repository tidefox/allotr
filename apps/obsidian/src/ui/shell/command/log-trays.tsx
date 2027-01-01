import {
  addDays,
  localDate,
  type CoverPreviewView,
  type LocalDate,
  type Money,
} from '@allotr/shared';
import type { ReactNode } from 'react';
import { TextField } from '@/components/form-fields';
import { draftErrorText, type DraftErrors } from '@/features/quick-entry/draft';
import type { CategoryOption } from '@/features/quick-entry/options';
import type { PanelInput } from '@/features/quick-entry/panel';
import type { Suggestion } from '@/features/quick-entry/recents';
import { formatTerminalDay } from '@/features/today/format';
import { formatMoney } from '@/lib/format-money';
import { cn } from '@/lib/utils';
import { t } from '@/messages/t';
import { onGridKeyDown } from './grid-keys.ts';
import { pickClass } from './log-parts.tsx';

// What opens under the note of the log panel, and the answer in its foot.

const locale = 'en';

const show = (amount: Money) =>
  formatMoney(amount, 'symbol', locale).replace('-', '−');

/** An earlier note or a category, offered under what is typed. */
export function SuggestionCell({
  id,
  suggestion,
  isActive,
  isChosen,
  mark,
  onTake,
}: {
  id: string;
  suggestion: Suggestion;
  isActive: boolean;
  /** A chip whose category the entry has. */
  isChosen: boolean;
  mark: (categoryId: string) => ReactNode;
  onTake: () => void;
}) {
  const isNote = suggestion.type === 'note';
  const categoryId = isNote ? suggestion.recent.categoryId : suggestion.id;
  const isChip = !isNote && suggestion.chip === true;
  return (
    <div
      id={id}
      role="option"
      aria-selected={isActive}
      aria-checked={isChip ? isChosen : undefined}
      // The focus stays where it is, and with it the on-screen keyboard.
      onMouseDown={(event) => {
        event.preventDefault();
      }}
      onPointerDown={(event) => {
        event.preventDefault();
      }}
      onClick={onTake}
      className={cn(
        pickClass,
        'cursor-pointer',
        (isActive || isChosen) && 'bg-selection',
        isChosen && 'edge',
      )}
    >
      {categoryId === null ? null : mark(categoryId)}
      <span className="min-w-0 truncate font-ui">
        {isNote ? suggestion.recent.note : lastPart(suggestion.label)}
      </span>
      {isChip ? null : (
        <span className="ml-auto shrink-0 whitespace-nowrap text-text-muted compact:hidden">
          {isNote ? show(suggestion.recent.amount) : t('shell.log.category')}
        </span>
      )}
    </div>
  );
}

/** "Food / Groceries" as "Groceries". */
function lastPart(label: string): string {
  return label.slice(label.lastIndexOf('/') + 1).trim();
}

/** The last used category first, then the user's own order. */
export function trayOrder(
  options: readonly CategoryOption[],
  lastId: string | undefined,
): readonly CategoryOption[] {
  const last = options.find((option) => option.id === lastId);
  return last === undefined
    ? options
    : [last, ...options.filter((option) => option !== last)];
}

export function CategoryTray({
  options,
  lastId,
  value,
  optional,
  mark,
  onPick,
}: {
  options: readonly CategoryOption[];
  lastId: string | undefined;
  value: string;
  /** A transfer can go without one. */
  optional: boolean;
  mark: (categoryId: string) => ReactNode;
  onPick: (categoryId: string) => void;
}) {
  return (
    <div
      role="group"
      aria-label={t('shell.log.category')}
      data-tray="category"
      onKeyDown={onGridKeyDown}
      className="grid grid-cols-2 gap-1 medium:grid-cols-3 wide:grid-cols-4"
    >
      {optional && value !== '' ? (
        <button
          type="button"
          className={cn(pickClass, 'text-text-muted')}
          onClick={() => {
            onPick('');
          }}
        >
          {t('quickEntry.noCategory')}
        </button>
      ) : null}
      {options.map(({ id, label }) => (
        <button
          key={id}
          type="button"
          title={label}
          aria-label={
            id === lastId ? `${label}, ${t('shell.log.lastUsed')}` : label
          }
          aria-pressed={id === value}
          onClick={() => {
            onPick(id);
          }}
          className={cn(pickClass, id === value && 'bg-selection')}
        >
          {mark(id)}
          <span className="min-w-0 truncate font-ui">{lastPart(label)}</span>
          {id === lastId ? (
            <span className="ml-auto shrink-0 text-text-muted compact:hidden">
              {t('shell.log.lastUsed')}
            </span>
          ) : null}
        </button>
      ))}
    </div>
  );
}

const DAYS = 12;

export function DayTray({
  today,
  day,
  time,
  withTime,
  errors,
  onDay,
  onTime,
}: {
  today: LocalDate;
  /** As typed; null for today. */
  day: string | null;
  time: string;
  /** Entry times are on. */
  withTime: boolean;
  errors: DraftErrors;
  /** `done` when a day was picked rather than typed. */
  onDay: (day: string, done: boolean) => void;
  onTime: (time: string) => void;
}) {
  const days = Array.from({ length: DAYS }, (_, back) =>
    back === 0 ? today : addDays(today, -back),
  );
  const chosen = day ?? today;
  return (
    <div data-tray="day" className="flex flex-col gap-2">
      <div
        role="group"
        aria-label={t('shell.log.day')}
        onKeyDown={onGridKeyDown}
        className="grid grid-cols-3 gap-1 medium:grid-cols-4 wide:grid-cols-6"
      >
        {days.map((date) => (
          <button
            key={date}
            type="button"
            aria-pressed={date === chosen}
            onClick={() => {
              onDay(date, true);
            }}
            className={cn(pickClass, date === chosen && 'bg-selection')}
          >
            {date === today
              ? t('shell.log.today')
              : formatTerminalDay(localDate(date), locale)}
          </button>
        ))}
      </div>
      <div className="grid max-w-120 grid-cols-2 items-start gap-2">
        <TextField
          label={t('shell.log.otherDay')}
          value={chosen}
          onChange={(typed) => {
            onDay(typed.trim(), false);
          }}
          placeholder={t('transactionDetail.edit.format')}
          error={
            errors.occurredOn === undefined
              ? undefined
              : draftErrorText(errors.occurredOn, '')
          }
        />
        {withTime ? (
          <TextField
            label={t('quickEntry.time')}
            value={time}
            onChange={onTime}
            placeholder={t('transactionDetail.edit.timeFormat')}
            error={
              errors.occurredTime === undefined
                ? undefined
                : draftErrorText(errors.occurredTime, '')
            }
          />
        ) : null}
      </div>
    </div>
  );
}

/** A phone's one line on cover: the first budget, and how many more. */
function CoverLine({ covers }: { covers: CoverPreviewView['covers'] }) {
  const [first] = covers;
  if (first === undefined) return null;
  return (
    <p className="flex max-w-full min-w-0 gap-2 whitespace-nowrap text-text-muted">
      <span>{t('shell.log.takesFrom', { amount: show(first.amount) })}</span>
      <span className="truncate font-ui">{first.name}</span>
      {covers.length === 1 ? null : (
        <span>{t('shell.log.takesMore', { count: covers.length - 1 })}</span>
      )}
    </p>
  );
}

/** What spreading the entry does to each day left, from the same preview. */
function SpreadLine({
  preview: { spread, allowance, daysLeft },
  isPending,
}: {
  preview: CoverPreviewView;
  isPending: boolean;
}) {
  if (spread.amountMinor === 0) return null;
  const { before, after, change } = allowance;
  return (
    <p className={cn(isPending && 'text-text-muted')}>
      {change.amountMinor === 0
        ? t('shell.log.spreadStays', { after: show(after) })
        : t('shell.log.spreads', {
            before: show(before),
            after: show(after),
            change: show(change),
            count: daysLeft,
          })}
    </p>
  );
}

/**
 * What the entry would leave, from the server's preview; where the API has
 * none, what to do next or that the figure follows once it is logged.
 */
export function Outcome({
  preview,
  isPending,
  input,
  needsCategory,
  asked,
  phone,
  fromSavings,
}: {
  preview: CoverPreviewView | null;
  /** The entry is spread, but savings pay it: the daily number has no part. */
  fromSavings: boolean;
  /** The preview is on its way. */
  isPending: boolean;
  input: PanelInput;
  needsCategory: boolean;
  /** Enter was pressed once and money set aside would be used. */
  asked: boolean;
  phone: boolean;
}) {
  if (preview !== null) {
    const { after } = preview.leftToday;
    return (
      <>
        <p>
          {t('shell.log.leaves')}{' '}
          <span
            className={cn(
              'font-semibold whitespace-nowrap',
              isPending
                ? 'text-text-muted'
                : after.amountMinor < 0
                  ? 'text-negative'
                  : 'text-positive',
            )}
          >
            {show(after)}
          </span>
        </p>
        {fromSavings ? (
          <p className="text-text-muted">{t('shell.log.spreadSavings')}</p>
        ) : (
          <SpreadLine preview={preview} isPending={isPending} />
        )}
        {preview.covers.length === 0 ? null : phone &&
          !preview.needsConfirmation ? (
          <CoverLine covers={preview.covers} />
        ) : (
          <p
            className={cn(
              'flex min-w-0 items-center gap-2',
              !preview.needsConfirmation && 'text-text-muted',
            )}
          >
            {preview.needsConfirmation ? (
              <span aria-hidden="true" className="size-2 shrink-0 bg-warning" />
            ) : null}
            <span>
              {t('shell.log.takes', {
                parts: preview.covers
                  .map((cover) =>
                    t('shell.log.takesPart', {
                      amount: show(cover.amount),
                      name: cover.name,
                    }),
                  )
                  .join(', '),
              })}
            </span>
          </p>
        )}
        {asked ? <p role="alert">{t('shell.log.setAside')}</p> : null}
      </>
    );
  }
  if (isPending) return null;
  let text: string;
  if (input.amount === '')
    text = t(phone ? 'shell.log.typeAmountShort' : 'shell.log.typeAmount');
  else if (needsCategory)
    text = t(
      phone
        ? 'shell.log.previewNeedsCategoryShort'
        : 'shell.log.previewNeedsCategory',
    );
  else text = t(phone ? 'shell.log.noPreviewShort' : 'shell.log.noPreview');
  return <p className="text-text-muted">{text}</p>;
}
