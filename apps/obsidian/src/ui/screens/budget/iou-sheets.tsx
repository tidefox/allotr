import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  formatMoneyInput,
  isLocalDate,
  localDate,
  type AccountView,
  type CategoryView,
  type IouDirectionView,
  type IouView,
  type LocalDate,
} from '@allotr/shared';
import { Button } from '@/components/buttons';
import { ChoiceField, TextField } from '@/components/form-fields';
import { Sheet } from '@/components/sheet';
import { parseEntryDate, positive, toLoanBody } from '@/features/ious/draft';
import { amountExample } from '@/features/quick-entry/draft';
import { formatTerminalDate } from '@/features/today/format';
import { ApiError } from '@/lib/api';
import { formatMoney } from '@/lib/format-money';
import {
  allIousQuery,
  createIou,
  iouQueryKeys,
  peopleQuery,
  repayIous,
  updateIou,
  writeOffIou,
} from '@/lib/ious';
import {
  accountsQuery,
  categoriesQuery,
  reverseTransaction,
  todayQuery,
} from '@/lib/ledger';
import { errorMessage } from '@/lib/problem';
import { randomId } from '@/lib/random-id';
import { t } from '@/messages/t';
import {
  accountChoicesFor,
  categoryChoicesFor,
} from '@/screens/transactions/detail/choices.ts';
import {
  dueDates,
  entryDates,
  ON_A_DATE,
  presetOf,
  type DatePreset,
} from './date-presets.ts';
import {
  DateChoice,
  More,
  SegmentField,
  SheetForm,
  SheetStatus,
} from './form-parts.tsx';
import { useErrors, type FieldErrors } from './use-errors.ts';

const locale = 'en';

/** What the server made for a new loan: the entry and its IOUs. */
export type CreatedIous = Awaited<ReturnType<typeof createIou>>;

export type IouFlow =
  | Readonly<{ kind: 'loan'; direction?: IouDirectionView }>
  | Readonly<{ kind: 'repay' | 'writeoff' | 'due' | 'delete'; iou: IouView }>;

function titleOf(flow: IouFlow): string {
  if (flow.kind === 'loan') return t('budgetGoalsIous.ious.sheets.loan');
  const { person, direction } = flow.iou;
  switch (flow.kind) {
    case 'repay':
      return direction === 'owed-to-me'
        ? t('budgetGoalsIous.ious.sheets.repay', { person })
        : t('budgetGoalsIous.ious.sheets.payBack', { person });
    case 'writeoff':
      return t('budgetGoalsIous.ious.sheets.writeOff', { person });
    case 'due':
      return t('budgetGoalsIous.ious.sheets.due', { person });
    case 'delete':
      return t('budgetGoalsIous.ious.sheets.delete', { person });
  }
}

/** One sheet for the IOU forms: new, repay, write off, due date, delete. */
export function IouSheet({
  flow,
  onClose,
  onRecorded,
}: {
  flow: IouFlow | null;
  onClose: () => void;
  /** A new loan or borrow was recorded: the entry the server made. */
  onRecorded?: (created: CreatedIous) => void;
}) {
  return (
    <Sheet
      isOpen={flow !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={flow === null ? '' : titleOf(flow)}
      closeLabel={t('budgetForms.close')}
    >
      {flow === null ? null : (
        <Forms flow={flow} onClose={onClose} onRecorded={onRecorded} />
      )}
    </Sheet>
  );
}

function Forms({
  flow,
  onClose,
  onRecorded,
}: {
  flow: IouFlow;
  onClose: () => void;
  onRecorded: ((created: CreatedIous) => void) | undefined;
}) {
  const today = useQuery(todayQuery).data?.today;
  const accounts = useQuery(accountsQuery).data?.accounts;
  const categories = useQuery(categoriesQuery).data?.categories;
  if (today === undefined || accounts === undefined || categories === undefined)
    return <SheetStatus>{t('budgetForms.loading')}</SheetStatus>;
  switch (flow.kind) {
    case 'loan':
      return (
        <LoanForm
          direction={flow.direction ?? 'owed-to-me'}
          accounts={accounts}
          today={today}
          onClose={onClose}
          onRecorded={onRecorded}
        />
      );
    case 'repay':
      return (
        <RepayForm
          key={flow.iou.id}
          iou={flow.iou}
          accounts={accounts}
          categories={categories}
          today={today}
          onClose={onClose}
        />
      );
    case 'writeoff':
      return (
        <WriteOffForm
          key={flow.iou.id}
          iou={flow.iou}
          categories={categoryChoicesFor(categories, 'expense')}
          today={today}
          onClose={onClose}
        />
      );
    case 'due':
      return (
        <DueForm
          key={flow.iou.id}
          iou={flow.iou}
          today={today}
          onClose={onClose}
        />
      );
    case 'delete':
      return <DeleteForm key={flow.iou.id} iou={flow.iou} onClose={onClose} />;
  }
}

function useIouChange<A, R>(
  run: (args: A) => Promise<R>,
  onDone: (result: R) => void,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSuccess: (result) => {
      for (const queryKey of iouQueryKeys)
        void queryClient.invalidateQueries({ queryKey });
      onDone(result);
    },
  });
}

/** A date field's text, and whether the user is typing one. */
function useDate(initial: string) {
  const [value, setValue] = useState(initial);
  const [typing, setTyping] = useState(false);
  return {
    value,
    typing,
    set: (next: string, typed: boolean) => {
      setValue(next);
      setTyping(typed);
    },
  };
}

/** The day in words, for the line that says what `more` holds. */
function dayText(presets: readonly DatePreset[], value: string): string {
  const id = presetOf(presets, value);
  if (id !== ON_A_DATE) return presets.find((p) => p.id === id)?.label ?? '';
  return isLocalDate(value)
    ? formatTerminalDate(localDate(value), locale)
    : value;
}

/** Why the entry's date cannot be used, or undefined when it can. */
function entryDateError(
  value: string,
  notBefore?: LocalDate,
): string | undefined {
  const result = parseEntryDate(value, notBefore);
  if (result.ok) return undefined;
  return result.error === 'invalid' || notBefore === undefined
    ? t('budgetForms.dateError')
    : t('budgetGoalsIous.ious.form.errors.beforeIou', {
        date: formatTerminalDate(notBefore, locale),
      });
}

const wrongAmount = (currency: string) =>
  t('budgetForms.amountError', { example: amountExample(currency, locale) });

/** Names used before that match what is typed; a tap fills the field. */
function EarlierNames({
  value,
  onPick,
}: {
  value: string;
  onPick: (name: string) => void;
}) {
  const names = useQuery(peopleQuery(value.trim())).data?.people ?? [];
  const shown = names.filter((name) => name !== value).slice(0, 4);
  if (shown.length === 0) return null;
  return (
    <div
      role="group"
      aria-label={t('transactionDetail.iou.suggestions')}
      className="-mt-2 flex flex-wrap gap-1"
    >
      {shown.map((name) => (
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

function LoanForm({
  direction: initialDirection,
  accounts,
  today,
  onClose,
  onRecorded,
}: {
  direction: IouDirectionView;
  accounts: readonly AccountView[];
  today: LocalDate;
  onClose: () => void;
  onRecorded: ((created: CreatedIous) => void) | undefined;
}) {
  const open = accounts.filter((a) => !a.archived);
  const [direction, setDirection] =
    useState<IouDirectionView>(initialDirection);
  const [accountId, setAccountId] = useState(open[0]?.id ?? '');
  const [person, setPerson] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [more, setMore] = useState(false);
  const date = useDate(today);
  const due = useDate('');
  const { errors, check, clear } = useErrors<
    'person' | 'amount' | 'date' | 'due'
  >();
  // One key for this form, so a retry never records the loan twice.
  const [key] = useState(() => randomId());
  const create = useIouChange(
    (body: Parameters<typeof createIou>[0]) => createIou(body, key),
    (created) => {
      onRecorded?.(created);
      onClose();
    },
  );
  const account = open.find((a) => a.id === accountId);
  const currency = account?.currency ?? 'USD';
  const dates = entryDates(today);
  const dues = dueDates(today);

  const submit = () => {
    const found: FieldErrors<'person' | 'amount' | 'date' | 'due'> = {};
    if (person.trim() === '')
      found.person = t('budgetGoalsIous.ious.form.errors.person');
    if (positive(amount, currency, locale) === null)
      found.amount = wrongAmount(currency);
    const badDate = entryDateError(date.value);
    if (badDate !== undefined) found.date = badDate;
    if (due.value.trim() !== '' && !isLocalDate(due.value))
      found.due = t('budgetForms.dateError');
    if (found.date !== undefined || found.due !== undefined) setMore(true);
    if (!check(found)) return;
    const result = toLoanBody(
      direction,
      accountId,
      { person, amount, dueOn: due.value },
      currency,
      locale,
      note,
    );
    if (result.ok)
      create.mutate({ ...result.body, occurredOn: localDate(date.value) });
  };

  return (
    <SheetForm
      onSubmit={submit}
      error={create.isError ? errorMessage(create.error) : null}
      pending={create.isPending}
      submitLabel={t('budgetGoalsIous.ious.form.record')}
      disabled={accountId === ''}
      onClose={onClose}
    >
      <SegmentField
        label={t('budgetGoalsIous.ious.form.direction')}
        value={direction}
        options={[
          { id: 'owed-to-me', label: t('budgetGoalsIous.ious.form.lend') },
          { id: 'owed-by-me', label: t('budgetGoalsIous.ious.form.borrow') },
        ]}
        onChange={setDirection}
      />
      <TextField
        label={t('budgetGoalsIous.ious.form.person')}
        value={person}
        autoFocus
        error={errors.person}
        onChange={(value) => {
          setPerson(value);
          clear('person');
        }}
      />
      <EarlierNames
        value={person}
        onPick={(name) => {
          setPerson(name);
          clear('person');
        }}
      />
      <TextField
        label={t('budgetGoalsIous.ious.form.amount', { currency })}
        value={amount}
        inputMode="decimal"
        error={errors.amount}
        onChange={(value) => {
          setAmount(value);
          clear('amount');
        }}
      />
      <More
        open={more}
        onToggle={() => {
          setMore(!more);
        }}
        summary={[
          due.value === ''
            ? t('budgetGoalsIous.ious.form.noDue')
            : t('budgetGoalsIous.ious.due', { date: dayText(dues, due.value) }),
          account?.name ?? '',
          dayText(dates, date.value),
        ]}
      >
        <DateChoice
          label={t('budgetGoalsIous.ious.form.due')}
          value={due.value}
          presets={dues}
          typing={due.typing}
          error={errors.due}
          onChange={(value, typed) => {
            due.set(value, typed);
            clear('due');
          }}
        />
        <ChoiceField
          label={
            direction === 'owed-to-me'
              ? t('budgetGoalsIous.ious.form.paidFrom')
              : t('budgetGoalsIous.ious.form.receivedIn')
          }
          value={accountId}
          choices={accountChoicesFor(open, [])}
          placeholder={t('budgetGoalsIous.ious.form.account')}
          onChange={(id) => {
            setAccountId(id);
            clear('amount');
          }}
        />
        <DateChoice
          label={t('budgetGoalsIous.ious.form.date')}
          value={date.value}
          presets={dates}
          typing={date.typing}
          error={errors.date}
          onChange={(value, typed) => {
            date.set(value, typed);
            clear('date');
          }}
        />
        <TextField
          label={t('budgetGoalsIous.ious.form.note')}
          value={note}
          onChange={setNote}
        />
      </More>
    </SheetForm>
  );
}

function RepayForm({
  iou,
  accounts,
  categories,
  today,
  onClose,
}: {
  iou: IouView;
  accounts: readonly AccountView[];
  categories: readonly CategoryView[];
  today: LocalDate;
  onClose: () => void;
}) {
  const currency = iou.outstanding.currency;
  const options = accounts.filter(
    (a) => !a.archived && a.currency === currency,
  );
  const toMe = iou.direction === 'owed-to-me';
  // With several open IOUs for the person, the payment goes to the person:
  // the server settles the oldest first and moves the surplus on. The most it
  // may take is the person's open total, which the server sends.
  const byPerson = iou.personOpen.count > 1;
  const owed = byPerson ? iou.personOpen.outstanding : iou.outstanding;
  const [accountId, setAccountId] = useState(options[0]?.id ?? '');
  const [amount, setAmount] = useState(formatMoneyInput(owed, locale));
  const [more, setMore] = useState(false);
  const date = useDate(today);
  const dates = entryDates(today);
  const { errors, check, clear } = useErrors<'amount' | 'date'>();
  const surplusChoices = categoryChoicesFor(
    categories,
    toMe ? 'income' : 'expense',
  );
  const [surplusId, setSurplusId] = useState(surplusChoices[0]?.id ?? '');
  const repay = useIouChange(repayIous, onClose);
  // More than is owed (a round-up or a tip): the server settles what is owed
  // and records the rest, so the browser only compares.
  const parsed = positive(amount, currency, locale);
  const over = parsed !== null && parsed.amountMinor > owed.amountMinor;

  if (options.length === 0)
    return (
      <SheetStatus>
        {t('budgetGoalsIous.ious.form.noAccount', { currency })}
      </SheetStatus>
    );

  const submit = () => {
    const found: FieldErrors<'amount' | 'date'> = {};
    if (parsed === null) found.amount = wrongAmount(currency);
    const badDate = entryDateError(date.value, iou.recordedOn);
    if (badDate !== undefined) {
      found.date = badDate;
      setMore(true);
    }
    if (!check(found) || parsed === null) return;
    const settled = over ? owed : parsed;
    repay.mutate({
      accountId,
      direction: iou.direction,
      occurredOn: localDate(date.value),
      ...(byPerson
        ? { person: iou.person, amount: settled }
        : { settles: [{ iouId: iou.id, amount: settled }] }),
      ...(over ? { paid: parsed, surplusCategoryId: surplusId } : {}),
    });
  };

  return (
    <SheetForm
      onSubmit={submit}
      error={repay.isError ? errorMessage(repay.error) : null}
      pending={repay.isPending}
      submitLabel={t('budgetGoalsIous.ious.form.record')}
      disabled={over && surplusId === ''}
      onClose={onClose}
    >
      <div>
        <TextField
          label={t('budgetGoalsIous.ious.form.amount', { currency })}
          value={amount}
          inputMode="decimal"
          autoFocus
          error={errors.amount}
          onChange={(value) => {
            setAmount(value);
            clear('amount');
          }}
        />
        <p className="pt-1 text-text-muted">
          {byPerson
            ? t('budgetGoalsIous.ious.form.stillOwedAcross', {
                count: iou.personOpen.count,
                amount: formatMoney(owed, 'symbol', locale),
              })
            : t('budgetGoalsIous.ious.form.stillOwed', {
                amount: formatMoney(owed, 'symbol', locale),
              })}
        </p>
      </div>
      {over ? (
        <div>
          <p className="pb-1 font-ui">
            {toMe
              ? t('budgetGoalsIous.ious.form.surplusIncome')
              : t('budgetGoalsIous.ious.form.surplusSpending')}
          </p>
          <ChoiceField
            label={t('budgetGoalsIous.ious.form.category')}
            value={surplusId}
            choices={surplusChoices}
            placeholder={t('budgetGoalsIous.ious.form.category')}
            onChange={setSurplusId}
          />
        </div>
      ) : null}
      <More
        open={more}
        onToggle={() => {
          setMore(!more);
        }}
        summary={[
          options.find((a) => a.id === accountId)?.name ?? '',
          dayText(dates, date.value),
        ]}
      >
        <ChoiceField
          label={
            toMe
              ? t('budgetGoalsIous.ious.form.arrivedIn')
              : t('budgetGoalsIous.ious.form.paidFrom')
          }
          value={accountId}
          choices={accountChoicesFor(options, [])}
          placeholder={t('budgetGoalsIous.ious.form.account')}
          onChange={setAccountId}
        />
        <DateChoice
          label={t('budgetGoalsIous.ious.form.date')}
          value={date.value}
          presets={dates}
          typing={date.typing}
          error={errors.date}
          onChange={(value, typed) => {
            date.set(value, typed);
            clear('date');
          }}
        />
      </More>
    </SheetForm>
  );
}

function WriteOffForm({
  iou,
  categories,
  today,
  onClose,
}: {
  iou: IouView;
  categories: readonly { id: string; label: string }[];
  today: LocalDate;
  onClose: () => void;
}) {
  const [categoryId, setCategoryId] = useState(categories[0]?.id ?? '');
  const [more, setMore] = useState(false);
  const date = useDate(today);
  const dates = entryDates(today);
  const { errors, check, clear } = useErrors<'date'>();
  const off = useIouChange(
    (on: LocalDate) => writeOffIou(iou.id, { categoryId, occurredOn: on }),
    onClose,
  );
  const submit = () => {
    const bad = entryDateError(date.value, iou.recordedOn);
    if (bad !== undefined) setMore(true);
    if (check(bad === undefined ? {} : { date: bad }))
      off.mutate(localDate(date.value));
  };
  return (
    <SheetForm
      onSubmit={submit}
      error={off.isError ? errorMessage(off.error) : null}
      pending={off.isPending}
      submitLabel={t('budgetGoalsIous.ious.form.confirmWriteOff')}
      disabled={categoryId === ''}
      onClose={onClose}
    >
      <p className="font-ui">
        {t('budgetGoalsIous.ious.form.writeOffBody', {
          amount: formatMoney(iou.outstanding, 'symbol', locale),
        })}
      </p>
      <ChoiceField
        label={t('budgetGoalsIous.ious.form.category')}
        value={categoryId}
        choices={categories}
        placeholder={t('budgetGoalsIous.ious.form.category')}
        onChange={setCategoryId}
      />
      <More
        open={more}
        onToggle={() => {
          setMore(!more);
        }}
        summary={[dayText(dates, date.value)]}
      >
        <DateChoice
          label={t('budgetGoalsIous.ious.form.date')}
          value={date.value}
          presets={dates}
          typing={date.typing}
          error={errors.date}
          onChange={(value, typed) => {
            date.set(value, typed);
            clear('date');
          }}
        />
      </More>
    </SheetForm>
  );
}

function DueForm({
  iou,
  today,
  onClose,
}: {
  iou: IouView;
  today: LocalDate;
  onClose: () => void;
}) {
  const due = useDate(iou.dueOn ?? '');
  const { errors, check, clear } = useErrors<'due'>();
  const save = useIouChange(
    (body: Parameters<typeof updateIou>[1]) => updateIou(iou.id, body),
    onClose,
  );
  const submit = () => {
    const text = due.value.trim();
    const bad = text === '' ? due.typing : !isLocalDate(text);
    if (check(bad ? { due: t('budgetForms.dateError') } : {}))
      save.mutate({ dueOn: text === '' ? null : localDate(text) });
  };
  return (
    <SheetForm
      onSubmit={submit}
      error={save.isError ? errorMessage(save.error) : null}
      pending={save.isPending}
      submitLabel={t('budgetGoalsIous.ious.form.saveDue')}
      onClose={onClose}
    >
      <DateChoice
        label={t('budgetGoalsIous.ious.form.due')}
        value={due.value}
        presets={dueDates(today)}
        typing={due.typing}
        error={errors.due}
        onChange={(value, typed) => {
          due.set(value, typed);
          clear('due');
        }}
      />
    </SheetForm>
  );
}

/**
 * Deletes the entry that recorded the IOU, with everyone else it recorded
 * (a split bill's other people, and the user's own share). The server
 * refuses while a payment still stands.
 */
function DeleteForm({ iou, onClose }: { iou: IouView; onClose: () => void }) {
  const all = useQuery(allIousQuery).data?.ious;
  const shared = (all ?? []).filter(
    (other) => other.originId === iou.originId && other.id !== iou.id,
  );
  const remove = useIouChange(() => reverseTransaction(iou.originId), onClose);
  const hasPayments =
    remove.error instanceof ApiError &&
    remove.error.problem.code === 'iou_has_payments';
  return (
    <SheetForm
      onSubmit={() => {
        remove.mutate(undefined);
      }}
      error={
        hasPayments
          ? t('budgetGoalsIous.ious.form.hasPayments')
          : remove.isError
            ? errorMessage(remove.error)
            : null
      }
      pending={remove.isPending}
      submitLabel={t('budgetGoalsIous.ious.form.confirmDelete')}
      onClose={onClose}
    >
      <p className="font-ui">{t('budgetGoalsIous.ious.form.deleteBody')}</p>
      {shared.length > 0 ? (
        <p className="font-ui text-text-muted">
          {t('budgetGoalsIous.ious.form.deleteShared', {
            names: shared.map((other) => other.person).join(', '),
          })}
        </p>
      ) : null}
    </SheetForm>
  );
}
