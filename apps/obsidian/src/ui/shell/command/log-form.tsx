import {
  formatMoneyInput,
  isLocalDate,
  localDate,
  type AccountView,
} from '@allotr/shared';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { ToggleButton, ToggleButtonGroup } from 'react-aria-components';
import { Button } from '@/components/buttons';
import { ChoiceField, TextField } from '@/components/form-fields';
import { OverlayScrollbar } from '@/components/overlay-scrollbar';
import { cubeSize } from '@/components/use-cubes';
import { useFrameWidth } from '@/components/use-frame-width';
import { sidesOfDraft, unsettledByNew } from '@/features/ledger/reconciled';
import { typeAmount } from '@/features/quick-entry/amount-text';
import {
  amountExample,
  draftErrorText,
  ENTRY_KINDS,
  type DraftErrors,
  type EntryKind,
} from '@/features/quick-entry/draft';
import {
  deviceStorage,
  rememberChoice,
} from '@/features/quick-entry/last-used';
import { categoryOptions } from '@/features/quick-entry/options';
import {
  billOf,
  blankInput,
  firstError,
  hasContent,
  isSpread,
  resolve,
  spreadsByCategory,
  switchesFor,
  toggle,
  toRequest,
  withKind,
  type PanelInput,
  type PanelProblem,
} from '@/features/quick-entry/panel';
import { previewRequest, usePreview } from '@/features/quick-entry/preview';
import {
  categoryChips,
  gridCategories,
  suggestionsFor,
  usualFor,
  type Suggestion,
} from '@/features/quick-entry/recents';
import { formatTerminalDay } from '@/features/today/format';
import {
  IconAddLine,
  IconArrowUpDownLine,
  IconCloseLine,
} from '@/generated/icons';
import { categoryStyles } from '@/lib/category-style';
import { useCurrencyOptions } from '@/lib/currency-options';
import { formatMoney } from '@/lib/format-money';
import { ledgerSettingsQuery, tagsQuery } from '@/lib/ledger';
import { cn } from '@/lib/utils';
import { readShortcutsEnabled, shortcutAction } from '@/lib/shortcuts';
import { t } from '@/messages/t';
import { LogAmount } from './log-amount.tsx';
import { CategoryShares, PeopleShares, TagChoices } from './log-extras.tsx';
import {
  AccountTiles,
  CategoryMark,
  categoryName,
  PanelSwitch,
  pickClass,
} from './log-parts.tsx';
import {
  CategoryTray,
  DayTray,
  Outcome,
  SuggestionCell,
  trayOrder,
} from './log-trays.tsx';
import { usePanelContext } from './use-panel-context.ts';
import { PayeeField } from '@/screens/transactions/detail/payee-field';
import { ReconciledNotice } from '@/screens/transactions/detail/reconciled-notice';
import {
  closeNewForm,
  dropUnfinished,
  returnEntry,
  setAsideReturned,
  setPreview,
  useCommandState,
  type Returned,
} from './store.ts';
import { inTurn, isSaving } from './save-queue.ts';
import { useLogEntry } from './use-log.ts';

// The form in the log panel (docs/ui.md §3). `LogPanel` is the frame around it.

const locale = 'en';

const kindFill: Record<EntryKind, string> = {
  expense: 'selected:bg-negative',
  income: 'selected:bg-positive',
  transfer: 'selected:bg-text',
};
const kindText: Record<EntryKind, string> = {
  expense: 'text-negative',
  income: 'text-positive',
  transfer: 'text-text',
};
/** Typed into an empty amount, these pick the kind, as in a typed line. */
const kindKeys: Readonly<Record<string, EntryKind>> = {
  '-': 'expense',
  '−': 'expense',
  '+': 'income',
  '=': 'transfer',
  '>': 'transfer',
};

/** What a form starts with, and whether it goes on from a closed one. */
export type Start = Readonly<{
  input: PanelInput;
  resumed: boolean;
  /** Filled in from a typed line: the focus goes to what it lacks. */
  fromLine?: boolean;
  /** Back from a save that needs the user. */
  returned?: Returned | null;
}>;

/** `n` on the log button, for the next entry. */
const isNextEntryKey = (event: KeyboardEvent<HTMLElement>) =>
  (event.target as HTMLElement).matches('button[type="submit"]') &&
  shortcutAction(
    {
      key: event.key,
      ctrlKey: event.ctrlKey,
      metaKey: event.metaKey,
      altKey: event.altKey,
      repeat: event.repeat,
      isComposing: event.nativeEvent.isComposing,
      target: null,
    },
    readShortcutsEnabled(deviceStorage()),
  )?.type === 'log';

/** An amount as the panel writes it while it is typed. */
export const grouped = (text: string) => typeAmount('', text, text.length).text;

/** A currency for a new price: one of the user's others, else a common one. */
function firstForeign(
  currency: string,
  accounts: readonly AccountView[],
): string {
  return (
    accounts.find((a) => a.currency !== currency)?.currency ??
    (currency === 'EUR' ? 'USD' : 'EUR')
  );
}

/** Cubes the phone's form needs to show all its rows with the large figure. */
const ROOMY = 53;

/**
 * Whether the form has less height than that, as over the keyboard with a
 * large cube. It then takes the small figure and lower rows.
 */
function useIsShort(form: HTMLFormElement | null, phone: boolean): boolean {
  const [short, setShort] = useState(false);
  useLayoutEffect(() => {
    if (form === null || !phone) return;
    const read = () => {
      setShort(form.clientHeight < ROOMY * cubeSize(form));
    };
    read();
    const observer = new ResizeObserver(read);
    observer.observe(form);
    return () => {
      observer.disconnect();
    };
  }, [form, phone]);
  return phone && short;
}

type Tray = 'category' | 'day' | null;

/**
 * What stands under an empty note: category chips, none for an entry split
 * over categories. `undefined` for a transfer, which offers its recent notes.
 */
function chipsFor(
  input: PanelInput,
  context: NonNullable<ReturnType<typeof usePanelContext>>,
): readonly string[] | undefined {
  if (input.kind === 'transfer') return undefined;
  if (input.lines.length > 0) return [];
  return categoryChips(
    context.entries,
    input.kind,
    categoryOptions(context.categories, input.kind),
    context.lastUsed[input.kind]?.categoryId,
  );
}

/** A place an error can send the focus to. */
type Spot = 'amount' | 'note' | 'category' | 'day' | `field:${string}`;

export function LogForm({
  start,
  onKind,
  typedRef,
}: {
  start: () => Start;
  onKind: (kind: EntryKind) => void;
  typedRef: { current: PanelInput | null };
}) {
  const [first] = useState(start);
  const [input, setInput] = useState(first.input);
  const [resumed, setResumed] = useState(first.resumed);
  const [tray, setTray] = useState<Tray>(null);
  // The suggestion the arrows are on. While a note is typed the first match
  // is the one Enter takes; before that, only one the arrows went to.
  const [active, setActive] = useState(0);
  const [pointing, setPointing] = useState(false);
  const [tagsOpen, setTagsOpen] = useState(input.tagIds.length > 0);
  const [payeeOpen, setPayeeOpen] = useState(input.payee !== '');
  const [problem, setProblem] = useState<PanelProblem | null>(null);
  const [confirmed, setConfirmed] = useState(first.returned?.confirm ?? null);
  const [refusal, setRefusal] = useState(first.returned?.error ?? null);
  const { log } = useLogEntry();
  const { unlogged } = useCommandState();
  const phone = useFrameWidth() < 600;
  const navigate = useNavigate();
  const id = useId();

  const busyRef = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  const [formElement, setFormElement] = useState<HTMLFormElement | null>(null);
  const short = useIsShort(formElement, phone);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const amountInput = useRef<{ focus: () => void }>(null);
  const noteInput = useRef<HTMLInputElement>(null);

  const context = usePanelContext(input.kind, input.note);
  const tags = useQuery(tagsQuery).data?.tags ?? [];
  const settings = useQuery(ledgerSettingsQuery).data;
  const currencyOptions = useCurrencyOptions(locale);

  useEffect(() => {
    typedRef.current = hasContent(input) ? input : null;
    onKind(input.kind);
  }, [input, onKind, typedRef]);

  const resolved = useMemo(
    () => (context === null ? null : resolve(input, context)),
    [input, context],
  );
  const result = useMemo(
    () =>
      context === null || resolved === null
        ? null
        : toRequest(input, resolved.draft, context),
    [input, resolved, context],
  );
  const request = result === null ? null : previewRequest(input, result);
  // The panel stays on screen while it slides out: its figures stay as saved.
  const [saving, setSaving] = useState(false);
  const { preview, settled, ask } = usePreview(request, saving);
  useEffect(() => {
    setPreview(
      preview === null ? null : { ...preview.leftToday, stale: !settled },
    );
  }, [preview, settled]);

  // From a typed line: on to what is missing, once the ledger is there to
  // say what that is.
  const [placed, setPlaced] = useState(first.fromLine !== true);
  if (!placed && context !== null && resolved !== null) {
    setPlaced(true);
    const lacks =
      resolved.draft.categoryId === '' &&
      input.kind !== 'transfer' &&
      input.lines.length === 0;
    const offered =
      input.note.trim() === ''
        ? (chipsFor(input, context) ?? context.recents)
        : suggestionsFor(input.note, context.recents, []);
    const known = offered.length > 0;
    if (input.amount !== '' && lacks && !known) setTray('category');
  }
  // A switch opens its part below the others, which on a phone can be out of
  // sight.
  const extras = useRef<HTMLDivElement>(null);
  const opened =
    (input.people?.length ?? -1) +
    input.lines.length +
    (input.foreignCurrency === '' ? 0 : 1) +
    [tagsOpen, payeeOpen, input.outside, input.monthly].filter(Boolean).length;
  const openedBefore = useRef(opened);
  useEffect(() => {
    if (opened > openedBefore.current)
      extras.current?.scrollIntoView({ block: 'nearest' });
    openedBefore.current = opened;
  }, [opened]);

  const goesOn = first.fromLine === true && first.input.amount !== '';
  const lacksReceived =
    first.input.kind === 'transfer' && first.input.received === '';
  useEffect(() => {
    if (!placed || !goesOn) return;
    (
      form.current?.querySelector<HTMLElement>(
        lacksReceived
          ? '[data-log-part="received"] input'
          : '[data-tray="category"] button',
      ) ?? noteInput.current
    )?.focus();
  }, [placed, goesOn, lacksReceived]);

  // Back by itself, perhaps under the next entry's first key: the focus goes
  // to the button, where typing changes nothing and `n` starts that entry.
  const cameBack = first.returned != null && context !== null;
  useEffect(() => {
    if (cameBack)
      form.current
        ?.querySelector<HTMLElement>('button[type="submit"]')
        ?.focus();
  }, [cameBack]);

  if (context === null || resolved === null || result === null)
    return (
      <p role="status" className="px-pad py-4 text-text-muted">
        {t('quickEntry.loading')}
      </p>
    );

  if (context.accounts.every((account) => account.archived))
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 p-pad">
        <p>{t('shell.log.noAccount')}</p>
        <Button
          autoFocus
          onPress={() => {
            closeNewForm();
            void navigate({ to: '/accounts' });
          }}
        >
          {t('shell.log.addAccount')}
        </Button>
      </div>
    );

  const { draft } = resolved;
  const errors: DraftErrors = problem?.at === 'draft' ? problem.errors : {};
  const open = context.accounts.filter((a) => !a.archived);
  const account = open.find((a) => a.id === draft.accountId);
  const toAccount = open.find((a) => a.id === draft.toAccountId);
  const currency = account?.currency ?? 'USD';
  const styles = categoryStyles(context.categories);
  const options = categoryOptions(context.categories, input.kind);
  const suggestions = suggestionsFor(
    input.note,
    context.recents,
    options,
    chipsFor(input, context),
  );
  const searching = input.note.trim() !== '';
  // A phone's grid keeps to two rows. Its categories stay in reach while a
  // note is typed, as there is no category button beside it.
  const inGrid = phone && input.kind !== 'transfer';
  const matches = searching ? suggestions.slice(0, 3) : [];
  const grid =
    inGrid && input.lines.length === 0
      ? gridCategories(
          chipsFor(input, context) ?? [],
          options.map(({ id }) => id),
          draft.categoryId,
          matches.length,
        )
      : { ids: [], more: false };
  const chips = suggestionsFor('', [], options, grid.ids);
  // What the arrows and Enter go through. A transfer has two rows of accounts
  // to show on a phone.
  const shownSuggestions =
    tray !== null
      ? []
      : inGrid
        ? searching
          ? matches
          : chips
        : phone
          ? suggestions.slice(0, 2)
          : suggestions;
  const cells =
    inGrid && searching && tray === null
      ? [...matches, ...chips]
      : shownSuggestions;
  const selected = searching
    ? Math.min(active, shownSuggestions.length - 1)
    : active;
  const usual = usualFor(input.note, context.recents);

  const patch = (next: Partial<PanelInput>) => {
    setInput((before) => ({ ...before, ...next }));
    setProblem(null);
    setRefusal(null);
  };
  const goTo = (spot: Spot) => {
    // These two are always there, so the focus is never nowhere.
    if (spot === 'amount') amountInput.current?.focus();
    else if (spot === 'note') noteInput.current?.focus();
    else
      // After the render that opens what the focus goes to.
      requestAnimationFrame(() => {
        form.current
          ?.querySelector<HTMLElement>(
            spot === 'category' || spot === 'day'
              ? `[data-tray="${spot}"] button`
              : spot.slice('field:'.length),
          )
          ?.focus();
      });
  };
  const changeKind = (kind: EntryKind) => {
    setInput((before) => withKind(before, kind));
    setProblem(null);
    setTray(null);
    setRefusal(null);
  };

  const fail = (found: PanelProblem) => {
    setProblem(found);
    if (found.at === 'note') goTo('note');
    else if (found.at === 'people') {
      const [wrong] = Object.keys(found.errors);
      goTo(
        wrong === undefined
          ? 'field:[data-log-field="person"]'
          : `field:[data-log-part="people"] .field[aria-invalid="true"]`,
      );
    } else {
      const field = firstError(draft, found.errors);
      if (field === 'categoryId') {
        setTray('category');
        goTo('category');
      } else if (field === 'occurredOn' || field === 'occurredTime') {
        setTray('day');
        goTo('field:.field[aria-invalid="true"]');
      } else if (field === 'amount' || field === null) goTo('amount');
      else if (field === 'accountId' || field === 'toAccountId')
        goTo('field:[data-log-part="accounts"] input:not([disabled])');
      else if (field.endsWith('.categoryId'))
        goTo(`field:[data-log-line="${field.split('.')[1] ?? '0'}"] button`);
      else if (field === 'lines') goTo('field:[data-log-line="0"] input');
      else goTo('field:.field[aria-invalid="true"]');
    }
  };

  // Cover that reaches money set aside asks once more (FR-C12). The answer
  // counts for this very entry only.
  const requestKey = JSON.stringify(request);
  const asked = confirmed === requestKey;

  // The panel closes as soon as the entry is submitted, so that whatever is
  // typed next goes into the next one. It comes back only when the user is
  // needed: cover to confirm that was not known yet, or a refusal.
  const submit = () => {
    // One Enter at a time, and none once it is closing.
    if (busyRef.current) return;
    if (!result.ok) {
      fail(result.problem);
      return;
    }
    // While an entry before this one is saved, the answer on hand is old.
    const known = settled && !isSaving();
    if (!asked && known && preview?.needsConfirmation === true) {
      setConfirmed(requestKey);
      return;
    }
    busyRef.current = true;
    setSaving(true);
    rememberChoice(deviceStorage(), draft);
    closeNewForm();

    const entry = { body: result.request, monthly: input.monthly };
    const comeBack = (returned: Returned) => {
      returnEntry(input, returned);
    };
    void inTurn(async () => {
      if (!asked && !known && (await ask())?.needsConfirmation === true) {
        comeBack({ confirm: requestKey });
        return;
      }
      await log({
        ...entry,
        onError: (reason) => {
          comeBack({ error: reason });
        },
      });
    });
  };

  const take = (suggestion: Suggestion) => {
    setActive(0);
    if (suggestion.type === 'category' && suggestion.chip === true) {
      // Pressed again it is cleared. A choice of the user's becomes no choice,
      // so a note can still bring its own; a default is turned down.
      const { id } = suggestion;
      patch({
        categoryId:
          input.categoryId === id ? null : draft.categoryId === id ? '' : id,
      });
    } else if (suggestion.type === 'category') {
      // The words were the category, not a note.
      patch({ categoryId: suggestion.id, note: '' });
    } else {
      const { recent } = suggestion;
      const same = open.find((a) => a.id === recent.accountId);
      patch({
        note: recent.note,
        ...(input.amount === '' && same?.currency === recent.amount.currency
          ? {
              amount: grouped(formatMoneyInput(recent.amount, locale)),
            }
          : {}),
      });
    }
    // On a phone a chip leaves the keyboard that is up as it is.
    if (!(phone && suggestion.type === 'category' && suggestion.chip === true))
      noteInput.current?.focus();
  };

  /** After a tray's pick. On a phone no keyboard comes up over the rest. */
  const goOn = () => {
    if (!phone) goTo('note');
    else if (input.amount === '') goTo('amount');
    // Always there, so at once: the next Enter is for it.
    else
      form.current
        ?.querySelector<HTMLElement>('button[type="submit"]')
        ?.focus();
  };

  const onAmountKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return;
    const kind = kindKeys[event.key];
    if (kind !== undefined && (input.amount === '' || kind === 'transfer')) {
      event.preventDefault();
      changeKind(kind);
      return;
    }
    // Letters are the note's, so there is no need to move there first.
    if (/^\p{L}$/u.test(event.key) && !event.altKey) {
      event.preventDefault();
      setTray(null);
      setActive(0);
      patch({ note: input.note + event.key });
      noteInput.current?.focus();
      return;
    }
    if (
      event.key === ' ' ||
      (event.key === 'Enter' &&
        input.amount !== '' &&
        input.note.trim() === '' &&
        input.kind !== 'transfer')
    ) {
      event.preventDefault();
      noteInput.current?.focus();
    }
  };

  const onNoteKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.ctrlKey || event.metaKey) return;
    const count = shownSuggestions.length;
    if (count === 0) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setPointing(true);
      setActive(pointing || searching ? (selected + step + count) % count : 0);
    } else if (event.key === 'Enter' && (searching || pointing)) {
      const suggestion = shownSuggestions[selected];
      if (suggestion === undefined) return;
      event.preventDefault();
      setPointing(false);
      take(suggestion);
    }
  };

  const problemText = ((): string | null => {
    if (refusal !== null) return refusal;
    if (problem === null) return null;
    if (problem.at === 'note') return t('shell.log.monthly.needsName');
    if (problem.at === 'people') return t(`shell.log.people.${problem.reason}`);
    const field = firstError(draft, problem.errors);
    const key = field === null ? undefined : problem.errors[field];
    if (field === null || key === undefined) return null;
    const of =
      field === 'received'
        ? (toAccount?.currency ?? currency)
        : field === 'foreign' ||
            (field.startsWith('lines.') && input.foreign !== '')
          ? input.foreignCurrency
          : currency;
    const text = draftErrorText(key, amountExample(of, locale));
    // The amount on top is there already, so say which other one is meant.
    return field === 'received' || field === 'foreign'
      ? `${t(field === 'received' ? 'quickEntry.receivedIn' : 'quickEntry.priceIn', { currency: of })}: ${text}`
      : text;
  })();

  const listId = `${id}-list`;
  const optionId = (index: number) => `${id}-option-${String(index)}`;
  const pointed =
    shownSuggestions.length > 0 && (searching || pointing) ? selected : -1;
  const dayText =
    input.day === null || input.day === context.today
      ? t('shell.log.today')
      : isLocalDate(input.day)
        ? formatTerminalDay(localDate(input.day), locale)
        : input.day;

  // A phone folds the switches away until one is wanted or on.
  const folded =
    phone &&
    !optionsOpen &&
    !tagsOpen &&
    !payeeOpen &&
    input.people === null &&
    input.lines.length === 0 &&
    input.foreignCurrency === '' &&
    input.spread === null &&
    !input.outside &&
    !input.monthly;

  // A transfer and a shared bill have no payee.
  const takesPayee = input.kind !== 'transfer' && input.people === null;

  const setSwitch = (name: ReturnType<typeof switchesFor>[number]) => {
    patch(
      toggle(
        input,
        name,
        draft.categoryId,
        spreadsByCategory(draft, context.categories),
      ),
    );
    if (name === 'people' && input.people === null)
      goTo('field:[data-log-part="people"] button, [data-log-field="person"]');
    if (name === 'categories' && input.lines.length === 0)
      goTo('field:[data-log-line="0"] button');
  };

  return (
    <form
      ref={(element) => {
        form.current = element;
        setFormElement(element);
      }}
      noValidate
      autoComplete="off"
      aria-label={t('shell.log.title')}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      // On the way down: the account tiles keep Enter to themselves.
      onKeyDownCapture={(event) => {
        if (isNextEntryKey(event) && (refusal !== null || asked)) {
          event.preventDefault();
          event.stopPropagation();
          setAsideReturned({
            panelInput: input,
            returned:
              refusal === null ? { confirm: requestKey } : { error: refusal },
          });
          return;
        }
        if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return;
        event.preventDefault();
        event.stopPropagation();
        submit();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && tray !== null) {
          // Escape goes back one step: the open tray first.
          event.stopPropagation();
          setTray(null);
          goTo('note');
        }
      }}
      className={cn('flex min-h-0 flex-col compact:flex-1', short && 'tight')}
    >
      <div className="flex h-strip shrink-0 items-stretch bg-raised">
        <ToggleButtonGroup
          aria-label={t('shell.log.kind')}
          selectionMode="single"
          disallowEmptySelection
          selectedKeys={[input.kind]}
          onSelectionChange={(keys) => {
            const [next] = [...keys];
            if (next === undefined) return;
            changeKind(next as EntryKind);
            amountInput.current?.focus();
          }}
          className="flex"
        >
          {ENTRY_KINDS.map((kind) => (
            <ToggleButton
              key={kind}
              id={kind}
              className={cn(
                'px-4 hover:bg-card selected:font-semibold selected:text-canvas',
                kindFill[kind],
              )}
            >
              {t(`shell.log.kinds.${kind}`)}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
        {resumed ? (
          <Button
            kind="bare"
            className="ml-auto h-full"
            onPress={() => {
              dropUnfinished();
              setResumed(false);
              setPayeeOpen(false);
              setInput(blankInput);
              setProblem(null);
              setTray(null);
              amountInput.current?.focus();
            }}
          >
            {t('shell.log.startOver')}
          </Button>
        ) : null}
        <button
          type="button"
          aria-label={t('shell.command.close')}
          onClick={() => {
            closeNewForm(typedRef.current);
          }}
          className={cn(
            'press flex min-w-strip items-center justify-center px-4 text-text-muted compact:px-0',
            !resumed && 'ml-auto',
          )}
        >
          {phone ? <IconCloseLine className="size-4" /> : '[esc]'}
        </button>
      </div>

      <OverlayScrollbar label={t('shell.log.title')} className="flex-1">
        <div className="flex flex-col wide:flex-row">
          <div
            className={cn(
              'shrink-0 px-2 wide:w-[34%] wide:max-w-104 wide:pt-6',
              kindText[input.kind],
            )}
          >
            <LogAmount
              ref={amountInput}
              label={t('quickEntry.amountIn', { currency })}
              value={input.amount}
              onChange={(amount) => {
                patch({ amount });
              }}
              kind={input.kind}
              currency={currency}
              locale={locale}
              invalid={errors.amount !== undefined}
              describedBy={`${id}-status`}
              onKeyDown={onAmountKey}
              short={short}
            />
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-2 p-3 wide:min-h-52 wide:pl-0 compact:gap-1.5 compact:px-pad compact:pt-0 compact:pb-1">
            <div
              className={cn('flex gap-px bg-chrome', short ? 'h-8' : 'h-field')}
            >
              <input
                ref={noteInput}
                role="combobox"
                aria-label={t('shell.log.note')}
                aria-expanded={shownSuggestions.length > 0}
                aria-controls={listId}
                aria-autocomplete="list"
                aria-activedescendant={
                  pointed === -1 ? undefined : optionId(pointed)
                }
                aria-invalid={problem?.at === 'note' || undefined}
                autoCapitalize="words"
                enterKeyHint="done"
                value={input.note}
                placeholder={t('shell.log.noteHint')}
                onFocus={() => {
                  setTray(null);
                }}
                onChange={(event) => {
                  setTray(null);
                  setActive(0);
                  setPointing(false);
                  patch({ note: event.target.value });
                }}
                onKeyDown={onNoteKey}
                className="field h-full min-w-0 flex-1 px-2 font-ui placeholder:text-text-muted"
              />
              {input.lines.length > 0 || inGrid ? null : (
                <button
                  type="button"
                  aria-expanded={tray === 'category'}
                  aria-invalid={errors.categoryId !== undefined || undefined}
                  aria-label={
                    draft.categoryId === ''
                      ? t('shell.log.category')
                      : t('shell.log.categoryIs', {
                          name: categoryName(
                            context.categories,
                            draft.categoryId,
                          ),
                          from:
                            resolved.categoryFrom === null
                              ? ''
                              : t('shell.log.usualHere'),
                        })
                  }
                  onClick={() => {
                    const next = tray === 'category' ? null : 'category';
                    setTray(next);
                    if (next !== null) goTo('category');
                  }}
                  className="flex max-w-[45%] shrink-0 items-center gap-2 bg-card px-2 hover:bg-card-raised"
                >
                  {draft.categoryId === '' ? (
                    <>
                      {input.kind === 'transfer' ? null : (
                        <span
                          aria-hidden="true"
                          className="size-2 shrink-0 bg-warning"
                        />
                      )}
                      {t('shell.log.category')}
                    </>
                  ) : (
                    <>
                      <CategoryMark id={draft.categoryId} styles={styles} />
                      <span className="truncate font-ui">
                        {categoryName(context.categories, draft.categoryId)}
                      </span>
                    </>
                  )}
                </button>
              )}
              <button
                type="button"
                aria-expanded={tray === 'day'}
                aria-label={t('shell.log.dayIs', {
                  day: [dayText, draft.occurredTime]
                    .filter((part) => part !== '')
                    .join(' '),
                })}
                onClick={() => {
                  const next = tray === 'day' ? null : 'day';
                  setTray(next);
                  if (next !== null) goTo('day');
                }}
                className="shrink-0 bg-card px-2 whitespace-nowrap hover:bg-card-raised"
              >
                {dayText}
                {draft.occurredTime === '' ? null : (
                  <span className="text-text-muted compact:hidden">
                    {' '}
                    {draft.occurredTime}
                  </span>
                )}
              </button>
            </div>

            {tray === 'category' ? (
              <CategoryTray
                options={trayOrder(
                  options,
                  context.lastUsed[input.kind]?.categoryId,
                )}
                lastId={context.lastUsed[input.kind]?.categoryId}
                value={draft.categoryId}
                optional={input.kind === 'transfer'}
                mark={(categoryId) => (
                  <CategoryMark id={categoryId} styles={styles} />
                )}
                onPick={(categoryId) => {
                  patch({ categoryId });
                  setTray(null);
                  goOn();
                }}
              />
            ) : tray === 'day' ? (
              <DayTray
                today={context.today}
                day={input.day}
                time={draft.occurredTime}
                withTime={
                  settings !== undefined &&
                  settings.entryTimes !== 'off' &&
                  input.people === null
                }
                errors={errors}
                onDay={(day, done) => {
                  patch({ day: day === context.today ? null : day });
                  if (!done) return;
                  setTray(null);
                  goOn();
                }}
                onTime={(time) => {
                  patch({ time });
                }}
              />
            ) : (
              <div
                id={listId}
                role="listbox"
                aria-label={t(
                  searching
                    ? 'shell.log.matches'
                    : input.kind === 'transfer'
                      ? 'shell.log.recent'
                      : 'shell.log.frequent',
                )}
                className={cn(
                  'grid min-h-13 grid-cols-3 content-start gap-1 compact:min-h-0 compact:empty:hidden',
                  input.kind === 'transfer' && 'compact:grid-cols-2',
                )}
              >
                {cells.map((suggestion, index) => (
                  <SuggestionCell
                    key={
                      suggestion.type === 'note'
                        ? suggestion.recent.note
                        : suggestion.id
                    }
                    id={optionId(index)}
                    suggestion={suggestion}
                    isActive={index === pointed}
                    isChosen={
                      suggestion.type === 'category' &&
                      suggestion.chip === true &&
                      suggestion.id === draft.categoryId
                    }
                    mark={(categoryId) => (
                      <CategoryMark id={categoryId} styles={styles} />
                    )}
                    onTake={() => {
                      take(suggestion);
                    }}
                  />
                ))}
                {grid.more ? (
                  <button
                    type="button"
                    data-more-categories
                    onClick={() => {
                      setTray('category');
                      goTo('category');
                    }}
                    className={cn(pickClass, 'text-text-muted')}
                  >
                    {t('shell.log.moreCategories')}
                  </button>
                ) : null}
                {phone || shownSuggestions.length > 0 ? null : (
                  <p className="col-span-full truncate text-text-muted">
                    {usual === undefined
                      ? searching &&
                        draft.categoryId === '' &&
                        input.lines.length === 0
                        ? t('shell.log.newNote')
                        : ''
                      : t('shell.log.lastTime', {
                          amount: formatMoney(usual.amount, 'symbol', locale),
                        })}
                  </p>
                )}
              </div>
            )}

            <div data-log-part="accounts" className="flex flex-col gap-2">
              <AccountTiles
                plain={input.kind !== 'transfer'}
                label={t(
                  input.kind === 'income' ? 'shell.log.into' : 'shell.log.from',
                )}
                accounts={open}
                value={draft.accountId}
                source={resolved.accountFrom}
                onChange={(accountId) => {
                  patch({
                    accountId,
                    // Taking the other side's account swaps the two.
                    ...(input.kind === 'transfer' &&
                    accountId === draft.toAccountId
                      ? { toAccountId: draft.accountId }
                      : {}),
                  });
                }}
              />
              {input.kind === 'transfer' ? (
                <AccountTiles
                  label={t('shell.log.to')}
                  accounts={open}
                  value={draft.toAccountId}
                  source={resolved.toAccountFrom}
                  disabledId={draft.accountId}
                  onChange={(toAccountId) => {
                    patch({ toAccountId });
                  }}
                />
              ) : null}
            </div>

            {input.kind === 'transfer' &&
            toAccount !== undefined &&
            toAccount.currency !== currency ? (
              <div data-log-part="received" className="w-52">
                <TextField
                  label={t('quickEntry.receivedIn', {
                    currency: toAccount.currency,
                  })}
                  value={input.received}
                  onChange={(received) => {
                    patch({ received });
                  }}
                  error={
                    errors.received === undefined
                      ? undefined
                      : draftErrorText(
                          errors.received,
                          amountExample(toAccount.currency, locale),
                        )
                  }
                  inputMode="decimal"
                />
              </div>
            ) : null}

            {/* One cell for the switches and for what a transfer has in their
                place, unseen: the panel is as tall for every type, so the
                types stay under the pointer. */}
            <div className="grid grid-cols-1 [&>*]:col-start-1 [&>*]:row-start-1">
              <div
                data-log-part="switches"
                className={
                  folded
                    ? 'flex flex-wrap items-center gap-x-6'
                    : // The columns of the chips above; a phone has as many as
                      // hold the longest label.
                      'grid content-start gap-x-1 compact:grid-cols-[repeat(auto-fill,minmax(calc(var(--u)*20.5),1fr))] medium:grid-cols-3'
                }
              >
                {input.kind === 'transfer' ? (
                  <button
                    type="button"
                    onClick={() => {
                      patch({
                        accountId: draft.toAccountId,
                        toAccountId: draft.accountId,
                      });
                    }}
                    className="flex h-hit items-center gap-2 text-text-muted hover:text-text"
                  >
                    <IconArrowUpDownLine className="size-4" />
                    {t('shell.log.swap')}
                  </button>
                ) : null}
                {folded ? (
                  <button
                    type="button"
                    aria-expanded={false}
                    onClick={() => {
                      setOptionsOpen(true);
                      // Off the field, so the keyboard makes room for them.
                      goTo('field:[data-log-part="switches"] button');
                    }}
                    className="flex h-hit items-center gap-2 text-text-muted hover:text-text"
                  >
                    <IconAddLine className="size-4" />
                    {t('shell.log.options')}
                  </button>
                ) : null}
                {folded && usual !== undefined ? (
                  <span className="ml-auto truncate text-text-muted">
                    {t('shell.log.lastTime', {
                      amount: formatMoney(usual.amount, 'symbol', locale),
                    })}
                  </span>
                ) : null}
                {(folded ? [] : switchesFor(input.kind)).map((name) => (
                  <PanelSwitch
                    key={name}
                    isOn={
                      name === 'people'
                        ? input.people !== null
                        : name === 'categories'
                          ? input.lines.length > 0
                          : name === 'spread'
                            ? isSpread(input, draft, context.categories)
                            : input[name]
                    }
                    onChange={() => {
                      setSwitch(name);
                    }}
                  >
                    {t(`shell.log.switches.${name}`)}
                  </PanelSwitch>
                ))}
                {folded ||
                input.kind === 'transfer' ||
                input.people !== null ? null : (
                  <PanelSwitch
                    isOn={input.foreignCurrency !== ''}
                    onChange={() => {
                      patch({
                        foreign: '',
                        foreignCurrency:
                          input.foreignCurrency === ''
                            ? firstForeign(currency, open)
                            : '',
                      });
                    }}
                  >
                    {t('shell.log.switches.foreign')}
                  </PanelSwitch>
                )}
                {takesPayee && !folded ? (
                  <PanelSwitch
                    isOn={payeeOpen}
                    onChange={() => {
                      // As with tags: closed, none is saved unseen.
                      if (payeeOpen) patch({ payee: '' });
                      else goTo('field:[data-log-part="payee"] input');
                      setPayeeOpen(!payeeOpen);
                    }}
                  >
                    {t('shell.log.switches.payee')}
                  </PanelSwitch>
                ) : null}
                {folded ? null : (
                  <PanelSwitch
                    isOn={tagsOpen}
                    onChange={() => {
                      // Closing it takes the tags off, so none are saved unseen.
                      if (tagsOpen) patch({ tagIds: [] });
                      setTagsOpen(!tagsOpen);
                    }}
                  >
                    {t('shell.log.switches.tags')}
                  </PanelSwitch>
                )}
              </div>
              {phone || input.kind === 'transfer' ? null : (
                <div
                  aria-hidden="true"
                  inert
                  className="invisible flex flex-col gap-2"
                >
                  <AccountTiles
                    label=""
                    accounts={open}
                    value={draft.accountId}
                    source={null}
                    onChange={() => undefined}
                  />
                  <div className="h-hit" />
                </div>
              )}
            </div>

            <div ref={extras} className="flex flex-col gap-2 empty:hidden">
              {takesPayee && payeeOpen ? (
                <div className="max-w-120">
                  <PayeeField
                    kind={input.kind === 'income' ? 'income' : 'expense'}
                    value={input.payee}
                    onChange={(payee) => {
                      patch({ payee });
                    }}
                    error={
                      errors.payee === undefined
                        ? undefined
                        : draftErrorText(errors.payee, '')
                    }
                  />
                </div>
              ) : null}
              {input.people === null ? null : (
                <div data-log-part="people">
                  <PeopleShares
                    people={input.people}
                    bill={billOf(draft, context)}
                    currency={currency}
                    errors={problem?.at === 'people' ? problem.errors : {}}
                    onChange={(people) => {
                      patch({ people });
                    }}
                  />
                </div>
              )}
              {input.foreignCurrency === '' ? null : (
                <div className="grid max-w-120 grid-cols-2 items-end gap-2">
                  <ChoiceField
                    label={t('shell.log.foreign.currency')}
                    value={input.foreignCurrency}
                    choices={currencyOptions
                      .filter(({ code }) => code !== currency)
                      .map(({ code, label }) => ({ id: code, label }))}
                    placeholder={t('shell.log.foreign.currency')}
                    onChange={(foreignCurrency) => {
                      patch({ foreignCurrency });
                    }}
                  />
                  <TextField
                    label={t('quickEntry.priceIn', {
                      currency: input.foreignCurrency,
                    })}
                    value={input.foreign}
                    onChange={(foreign) => {
                      patch({ foreign });
                    }}
                    error={
                      errors.foreign === undefined
                        ? undefined
                        : draftErrorText(
                            errors.foreign,
                            amountExample(input.foreignCurrency, locale),
                          )
                    }
                    inputMode="decimal"
                  />
                </div>
              )}
              {input.lines.length === 0 ? null : (
                <CategoryShares
                  draft={draft}
                  context={context}
                  categories={context.categories}
                  currency={
                    input.foreign.trim() === ''
                      ? currency
                      : input.foreignCurrency
                  }
                  errors={errors}
                  onChange={(lines) => {
                    patch({ lines });
                  }}
                />
              )}
              {tagsOpen ? (
                <TagChoices
                  tags={tags}
                  value={input.tagIds}
                  onChange={(tagIds) => {
                    patch({ tagIds });
                  }}
                />
              ) : null}
              {input.outside ? (
                <p className="text-text-muted">
                  {t('quickEntry.funding.outsideHint')}
                </p>
              ) : null}
              {input.monthly ? (
                <p className="text-text-muted">
                  {t('shell.log.monthly.hint', {
                    day: Number((input.day ?? context.today).slice(8, 10)) || 1,
                  })}
                </p>
              ) : null}
            </div>
          </div>
        </div>
      </OverlayScrollbar>

      <div className="flex min-h-cmd shrink-0 items-stretch bg-raised compact:min-h-12">
        <div
          id={`${id}-status`}
          className="flex min-w-0 flex-1 flex-wrap content-center items-center gap-x-4 py-1 pl-pad"
        >
          {problemText === null ? (
            <Outcome
              preview={preview}
              isPending={request !== null && !settled}
              input={input}
              needsCategory={
                draft.categoryId === '' &&
                input.kind === 'expense' &&
                input.lines.length === 0
              }
              asked={asked}
              phone={phone}
              fromSavings={
                isSpread(input, draft, context.categories) &&
                open.find((a) => a.id === draft.accountId)?.budgetGroup ===
                  'off'
              }
            />
          ) : (
            <p role="alert" className="text-negative">
              {problemText}
            </p>
          )}
          {/* A day the account was already reconciled past. Advice only. */}
          <div className="w-full pr-2 empty:hidden">
            <ReconciledNotice
              accounts={unsettledByNew(
                context.accounts,
                sidesOfDraft(draft),
                context.today,
              )}
              when="new"
            />
          </div>
          {/* One submitted before this one: the reply line has it afterwards. */}
          <p role="status" className="text-warning empty:hidden">
            {unlogged.length === 0 ? null : t('shell.log.unloggedWaits')}
          </p>
        </div>
        <Button
          // Still takes a press, which says what is missing.
          kind={phone && !result.ok ? 'plain' : 'primary'}
          type="submit"
          className={cn(
            'h-auto px-6',
            phone && !result.ok && 'text-text-muted',
          )}
        >
          {asked ? t('shell.log.logAnyway') : t('shell.log.logIt')}
          <span className="compact:hidden" aria-hidden="true">
            [enter]
          </span>
        </Button>
      </div>
    </form>
  );
}
