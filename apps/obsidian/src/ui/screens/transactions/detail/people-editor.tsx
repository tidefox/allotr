import { useQuery } from '@tanstack/react-query';
import type { Money } from '@allotr/shared';
import { Button } from '@/components/buttons';
import { IconAddLine, IconCloseLine } from '@/generated/icons';
import {
  emptyPerson,
  fillEven,
  type PersonDraft,
  type PersonError,
} from '@/features/ious/draft';
import { amountExample } from '@/features/quick-entry/draft';
import { peopleQuery } from '@/lib/ious';
import { t } from '@/messages/t';
import { lineClass, TextField } from './fields.tsx';

/** The most people the server takes in one entry. */
export const MAX_PEOPLE = 20;

/** Names used before that start like what was typed, as one-tap choices. */
function Suggestions({
  value,
  taken,
  onPick,
}: {
  value: string;
  /** The names in the form already. */
  taken: readonly string[];
  onPick: (name: string) => void;
}) {
  const names = useQuery(peopleQuery(value.trim()));
  const shown = (names.data?.people ?? []).filter(
    (name) => !taken.includes(name),
  );
  if (shown.length === 0) return null;
  return (
    <div
      role="group"
      aria-label={t('transactionDetail.iou.suggestions')}
      className="flex flex-wrap gap-1"
    >
      {shown.slice(0, 5).map((name) => (
        <Button
          key={name}
          onPress={() => {
            onPick(name);
          }}
        >
          {name}
        </Button>
      ))}
    </div>
  );
}

/**
 * The people a bill is split with: a name and an amount each. Amounts nobody
 * typed are shown, and saved by the caller, as even shares of the bill.
 */
export function PeopleEditor({
  people,
  bill,
  currency,
  locale,
  errors,
  onChange,
}: {
  people: readonly PersonDraft[];
  /** The whole bill, or null while it does not read as money. */
  bill: Money | null;
  currency: string;
  locale: string;
  errors: Readonly<Record<number, PersonError>>;
  onChange: (people: readonly PersonDraft[]) => void;
}) {
  const shown = fillEven(people, bill, locale);
  // One row of names to pick from is enough while several people are blank.
  const firstUnnamed = people.findIndex((p) => p.person === '');
  const update = (index: number, next: Partial<PersonDraft>) => {
    onChange(people.map((q, i) => (i === index ? { ...q, ...next } : q)));
  };
  return (
    <div className="flex flex-col gap-1">
      {/* The heads of the two columns; each field is named in full. */}
      <div aria-hidden="true" className="flex justify-between text-text-muted">
        <span>{t('transactionDetail.iou.who')}</span>
        <span>{t('transactionDetail.iou.share', { currency })}</span>
      </div>
      {shown.map((p, index) => (
        // Rows have no identity of their own; they are edited in place.
        <div
          key={index}
          role="group"
          aria-label={t('transactionDetail.iou.person', { n: index + 1 })}
          className="flex flex-col gap-1"
        >
          <div className={lineClass}>
            <TextField
              label={t('transactionDetail.iou.name', { n: index + 1 })}
              labelHidden
              value={p.person}
              placeholder={t('transactionDetail.iou.namePlaceholder')}
              error={
                errors[index] === 'person'
                  ? t('transactionDetail.iou.errors.person')
                  : undefined
              }
              onChange={(person) => {
                update(index, { person });
              }}
            />
            <TextField
              label={t('transactionDetail.iou.owes', {
                n: index + 1,
                currency: currency,
              })}
              labelHidden
              value={p.amount}
              inputMode="decimal"
              inputClassName="text-right"
              error={
                errors[index] === 'amount'
                  ? t('transactionDetail.iou.errors.amount', {
                      example: amountExample(currency, locale),
                    })
                  : undefined
              }
              onChange={(amount) => {
                update(index, { amount, edited: true });
              }}
            />
            {people.length > 1 ? (
              <Button
                icon={IconCloseLine}
                aria-label={t('transactionDetail.iou.remove', {
                  n: index + 1,
                })}
                className="size-field"
                onPress={() => {
                  onChange(people.filter((_, i) => i !== index));
                }}
              />
            ) : null}
          </div>
          {p.person === '' && index !== firstUnnamed ? null : (
            <Suggestions
              value={p.person}
              taken={people.map((q) => q.person)}
              onPick={(person) => {
                update(index, { person });
              }}
            />
          )}
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-1 pt-1">
        {people.length < MAX_PEOPLE ? (
          <Button
            icon={IconAddLine}
            onPress={() => {
              onChange([...people, emptyPerson]);
            }}
          >
            {t('transactionDetail.iou.add')}
          </Button>
        ) : null}
        {people.some((p) => p.edited === true) ? (
          <Button
            onPress={() => {
              onChange(people.map((p) => ({ ...p, edited: false })));
            }}
          >
            {t('transactionDetail.iou.evenly')}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
