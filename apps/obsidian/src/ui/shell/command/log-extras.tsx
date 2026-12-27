import type { CategoryView, Money, TagView } from '@allotr/shared';
import { useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import {
  Input,
  TextField as AriaTextField,
  ToggleButton,
} from 'react-aria-components';
import { Button } from '@/components/buttons';
import { ChoiceField, fieldClass, TextField } from '@/components/form-fields';
import {
  emptyPerson,
  fillEven,
  ownShareOf,
  type PersonDraft,
  type PersonError,
} from '@/features/ious/draft';
import {
  amountExample,
  draftErrorText,
  lineField,
  MAX_SPLIT_LINES,
  splitRemainder,
  type DraftErrors,
  type QuickEntryDraft,
  type SplitLineDraft,
} from '@/features/quick-entry/draft';
import {
  restLine,
  withRest,
  type PanelContext,
} from '@/features/quick-entry/panel';
import { payeeKey } from '@/features/quick-entry/recents';
import { formatMoney } from '@/lib/format-money';
import { peopleQuery } from '@/lib/ious';
import { cn } from '@/lib/utils';
import { t } from '@/messages/t';
import { categoryChoicesFor } from '@/screens/transactions/detail/choices';

// What the log panel's switches open: shares per person, shares per category
// and tags. Amounts are typed or split from what is typed (ADR 0030); the
// server checks them.

const locale = 'en';

const toggleClass =
  'flex h-hit max-w-full min-w-hit items-center bg-card px-2 hover:bg-card-raised selected:bg-primary selected:font-semibold selected:text-on-primary';

const MAX_PEOPLE = 20;
const KNOWN_PEOPLE = 6;

/** Who shares the bill, and what each owes. The rest is the user's. */
export function PeopleShares({
  people,
  bill,
  currency,
  errors,
  onChange,
}: {
  people: readonly PersonDraft[];
  /** The whole bill, or null while the amount does not read as money. */
  bill: Money | null;
  currency: string;
  errors: Readonly<Record<number, PersonError>>;
  onChange: (people: readonly PersonDraft[]) => void;
}) {
  const [name, setName] = useState('');
  const known = useQuery(peopleQuery('')).data?.people ?? [];
  const has = (person: string) =>
    people.some((p) => payeeKey(p.person) === payeeKey(person));
  const names = [
    ...people.map((p) => p.person),
    ...known.filter((person) => !has(person)).slice(0, KNOWN_PEOPLE),
  ].filter((person) => person.trim() !== '');
  const flip = (person: string) => {
    onChange(
      has(person)
        ? people.filter((p) => payeeKey(p.person) !== payeeKey(person))
        : [...people, { ...emptyPerson, person }],
    );
  };
  const add = () => {
    const person = name.trim();
    if (person !== '' && !has(person) && people.length < MAX_PEOPLE)
      onChange([...people, { ...emptyPerson, person }]);
    setName('');
  };
  const shown = fillEven(people, bill, locale);
  const mine = ownShareOf(bill, shown, locale);
  const over = mine !== null && mine.amountMinor < 0;
  return (
    <div
      role="group"
      aria-label={t('shell.log.people.label')}
      className="flex flex-col gap-2"
    >
      <div className="flex flex-wrap items-center gap-1">
        {names.map((person) => (
          <ToggleButton
            key={person}
            isSelected={has(person)}
            onChange={() => {
              flip(person);
            }}
            className={toggleClass}
          >
            <span className="truncate">{person}</span>
          </ToggleButton>
        ))}
        {/* Around the field, which would keep Escape to itself. */}
        <div
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || name.trim() === '') return;
            // Enter adds the person here instead of logging the entry.
            event.preventDefault();
            add();
          }}
        >
          <AriaTextField
            aria-label={t('shell.log.people.add')}
            value={name}
            onChange={setName}
            onBlur={add}
            className="w-40"
          >
            <Input
              data-log-field="person"
              placeholder={t('shell.log.people.placeholder')}
              autoComplete="off"
              className={cn(fieldClass, 'h-hit')}
            />
          </AriaTextField>
        </div>
        {people.some((p) => p.edited === true) ? (
          <Button
            kind="bare"
            onPress={() => {
              onChange(people.map((p) => ({ ...p, edited: false })));
            }}
          >
            {t('shell.log.people.evenly')}
          </Button>
        ) : null}
      </div>
      {people.length === 0 ? null : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(calc(var(--u)*15),1fr))] gap-1">
          <div className="flex min-w-0 flex-col bg-card px-2">
            <span className="text-text-muted">{t('shell.log.people.you')}</span>
            <span
              className={cn('leading-8 font-semibold', over && 'text-negative')}
            >
              {mine === null
                ? t('shell.log.people.unknown')
                : formatMoney(mine, 'symbol', locale).replace('-', '−')}
            </span>
          </div>
          {shown.map((person, index) => (
            <ShareField
              key={index}
              label={t('shell.log.people.owes', { name: person.person })}
              title={person.person}
              value={person.amount}
              error={
                errors[index] === undefined
                  ? undefined
                  : t('transactionDetail.iou.errors.amount', {
                      example: amountExample(currency, locale),
                    })
              }
              onChange={(amount) => {
                onChange(
                  people.map((p, i) =>
                    i === index ? { ...p, amount, edited: true } : p,
                  ),
                );
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/** A share: whose it is over an amount that can be typed over. */
function ShareField({
  label,
  title,
  value,
  error,
  onChange,
}: {
  label: string;
  title: string;
  value: string;
  error: string | undefined;
  onChange: (value: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <AriaTextField
      aria-label={label}
      value={value}
      onChange={onChange}
      isInvalid={error !== undefined}
      className="flex min-w-0 flex-col bg-card"
    >
      <span aria-hidden="true" className="truncate px-2 text-text-muted">
        {title}
      </span>
      <Input
        ref={input}
        inputMode="decimal"
        onFocus={() => {
          input.current?.select();
        }}
        className="field h-8 w-full min-w-0 px-2 font-semibold"
      />
    </AriaTextField>
  );
}

/** One entry over several categories: a line each, the last takes the rest. */
export function CategoryShares({
  draft,
  context,
  categories,
  currency,
  errors,
  onChange,
}: {
  draft: QuickEntryDraft;
  context: Pick<PanelContext, 'accounts' | 'locale'>;
  categories: readonly CategoryView[];
  /** The currency of the lines: the foreign price's, else the account's. */
  currency: string;
  errors: DraftErrors;
  onChange: (lines: readonly SplitLineDraft[]) => void;
}) {
  const choices = categoryChoicesFor(categories, draft.kind);
  const filled = withRest(draft, context);
  const rest = restLine(draft);
  const left = splitRemainder(filled, context);
  const patch = (index: number, next: Partial<SplitLineDraft>) => {
    onChange(
      draft.lines.map((line, i) => (i === index ? { ...line, ...next } : line)),
    );
  };
  const example = amountExample(currency, locale);
  const errorOf = (index: number, key: keyof SplitLineDraft) => {
    const error = errors[lineField(index, key)];
    return error === undefined ? undefined : draftErrorText(error, example);
  };
  return (
    <div
      role="group"
      aria-label={t('quickEntry.split.legend')}
      className="flex flex-col gap-1"
    >
      {draft.lines.map((line, index) => (
        <div
          key={index}
          data-log-line={index}
          className="grid grid-cols-[minmax(0,1fr)_calc(var(--u)*14)_var(--h-hit)] items-end gap-1"
        >
          <ChoiceField
            label={t('quickEntry.split.category', { n: index + 1 })}
            value={line.categoryId}
            choices={choices}
            placeholder={t('quickEntry.chooseCategory')}
            onChange={(categoryId) => {
              patch(index, { categoryId });
            }}
            error={errorOf(index, 'categoryId')}
          />
          <TextField
            label={
              index === rest && filled !== draft
                ? t('shell.log.categories.rest')
                : t('quickEntry.split.amount', { n: index + 1 })
            }
            value={line.amount}
            placeholder={filled.lines[index]?.amount}
            onChange={(amount) => {
              patch(index, { amount });
            }}
            error={errorOf(index, 'amount')}
            inputMode="decimal"
          />
          {draft.lines.length > 2 ? (
            <Button
              kind="danger"
              aria-label={t('quickEntry.split.remove', { n: index + 1 })}
              onPress={() => {
                onChange(draft.lines.filter((_, i) => i !== index));
              }}
              className="h-field px-0"
            >
              −
            </Button>
          ) : null}
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2">
        {draft.lines.length < MAX_SPLIT_LINES ? (
          <Button
            onPress={() => {
              onChange([...draft.lines, { categoryId: '', amount: '' }]);
            }}
          >
            {t('quickEntry.split.add')}
          </Button>
        ) : null}
        <p
          role="status"
          className={
            errors.lines === undefined ? 'text-text-muted' : 'text-negative'
          }
        >
          {left === null
            ? t('quickEntry.split.enterAmount')
            : left.amountMinor === 0
              ? t('quickEntry.split.assigned')
              : t(
                  left.amountMinor > 0
                    ? 'quickEntry.split.left'
                    : 'quickEntry.split.over',
                  {
                    amount: formatMoney(
                      { ...left, amountMinor: Math.abs(left.amountMinor) },
                      'symbol',
                      locale,
                    ),
                  },
                )}
        </p>
      </div>
    </div>
  );
}

/** The user's tags, to switch on and off. */
export function TagChoices({
  tags,
  value,
  onChange,
}: {
  tags: readonly TagView[];
  value: readonly string[];
  onChange: (ids: readonly string[]) => void;
}) {
  if (tags.length === 0)
    return <p className="text-text-muted">{t('shell.log.tags.none')}</p>;
  return (
    <div
      role="group"
      aria-label={t('shell.log.tags.label')}
      className="flex flex-wrap gap-1"
    >
      {tags.map((tag) => (
        <ToggleButton
          key={tag.id}
          isSelected={value.includes(tag.id)}
          onChange={(on) => {
            onChange(
              on ? [...value, tag.id] : value.filter((id) => id !== tag.id),
            );
          }}
          className={toggleClass}
        >
          <span className="truncate">{tag.name}</span>
        </ToggleButton>
      ))}
    </div>
  );
}
