import {
  formatMoneyInput,
  isLocalDate,
  localDate,
  type AccountView,
  type LocalDate,
  type TransactionView,
} from '@allotr/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import {
  Dialog,
  Modal,
  ModalOverlay,
  ToggleButton,
  ToggleButtonGroup,
} from 'react-aria-components';
import { Button } from '@/components/buttons';
import { ChoiceField, TextField } from '@/components/form-fields';
import { OverlayScrollbar } from '@/components/overlay-scrollbar';
import { useFrameWidth } from '@/components/use-frame-width';
import { useKeyboardInset } from '@/components/use-keyboard-inset';
import { typeAmount } from '@/features/quick-entry/amount-text';
import {
  amountExample,
  draftErrorText,
  ENTRY_KINDS,
  type DraftErrors,
  type EntryKind,
} from '@/features/quick-entry/draft';
import { readLastUsed, rememberChoice } from '@/features/quick-entry/last-used';
import { categoryOptions } from '@/features/quick-entry/options';
import {
  billOf,
  blankInput,
  firstError,
  hasContent,
  resolve,
  switchesFor,
  toggle,
  toRequest,
  withKind,
  type PanelContext,
  type PanelInput,
  type PanelProblem,
} from '@/features/quick-entry/panel';
import { previewRequest, usePreview } from '@/features/quick-entry/preview';
import {
  payeeKey,
  recentPayees,
  suggestionsFor,
  usualFor,
  type Suggestion,
} from '@/features/quick-entry/recents';
import { formatTerminalDay } from '@/features/today/format';
import { IconArrowUpDownLine, IconCloseLine } from '@/generated/icons';
import { categoryStyles } from '@/lib/category-style';
import { useCurrencyOptions } from '@/lib/currency-options';
import { formatMoney } from '@/lib/format-money';
import {
  accountsQuery,
  categoriesQuery,
  ledgerSettingsQuery,
  tagsQuery,
  todayQuery,
} from '@/lib/ledger';
import { cn } from '@/lib/utils';
import { t } from '@/messages/t';
import { LogAmount } from './log-amount.tsx';
import { CategoryShares, PeopleShares, TagChoices } from './log-extras.tsx';
import {
  AccountTiles,
  CategoryMark,
  categoryName,
  PanelSwitch,
} from './log-parts.tsx';
import {
  CategoryTray,
  DayTray,
  Outcome,
  SuggestionCell,
  trayOrder,
} from './log-trays.tsx';
import { recentEntriesQuery } from './recent-entries.ts';
import {
  closeNewForm,
  dropUnfinished,
  isPanelKind,
  setPreview,
  useCommandState,
} from './store.ts';
import { useLogEntry } from './use-log.ts';

// The log panel (ADR 0041, docs/ui.md §3): one place for spent, got and moved
// that rises out of the command line at every width. The amount is first and
// takes typing at once; a payee brings its usual account and category along;
// everything rarer is a switch inside.

const locale = 'en';

export function deviceStorage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

const kindFill: Record<EntryKind, string> = {
  expense: 'selected:bg-negative',
  income: 'selected:bg-positive',
  transfer: 'selected:bg-text',
};
const kindEdge: Record<EntryKind, string> = {
  expense: 'before:bg-negative',
  income: 'before:bg-positive',
  transfer: 'before:bg-text',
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
type Start = Readonly<{
  input: PanelInput;
  resumed: boolean;
  /** Filled in from a typed line: the focus goes to what it lacks. */
  fromLine?: boolean;
}>;

/** An amount as the panel writes it while it is typed. */
const grouped = (text: string) => typeAmount('', text, text.length).text;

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

export function LogPanel() {
  const { newForm, newFormPreset, panelInput, unfinished } = useCommandState();
  const isOpen = isPanelKind(newForm);
  const [overlay, setOverlay] = useState<HTMLDivElement | null>(null);
  const keyboard = useKeyboardInset(overlay);
  const wide = useFrameWidth() >= 600;
  const [kind, setKind] = useState<EntryKind>('expense');
  // What Escape or a tap outside would lose; handed over on closing.
  const typedRef = useRef<PanelInput | null>(null);
  // Each opening is a new form; the one on screen stays while it slides out.
  const [opening, setOpening] = useState({ open: false, id: 0 });
  if (opening.open !== isOpen)
    setOpening({ open: isOpen, id: opening.id + (isOpen ? 1 : 0) });

  const start = (): Start => {
    if (panelInput !== null)
      return {
        input: { ...panelInput, amount: grouped(panelInput.amount) },
        resumed: false,
        fromLine: true,
      };
    const asked = isPanelKind(newForm) ? newForm : 'expense';
    const { fromAccountId, intoAccountId } = newFormPreset;
    const plain = fromAccountId === undefined && intoAccountId === undefined;
    if (unfinished !== null && asked === 'expense' && plain)
      return { input: unfinished, resumed: true };
    return {
      input: {
        ...blankInput,
        kind: asked === 'split' ? 'expense' : asked,
        people: asked === 'split' ? [] : null,
        accountId:
          (asked === 'transfer' ? fromAccountId : intoAccountId) ?? null,
      },
      resumed: false,
    };
  };

  return (
    <ModalOverlay
      ref={setOverlay}
      isOpen={isOpen}
      onOpenChange={(open) => {
        if (!open) closeNewForm(typedRef.current);
      }}
      isDismissable
      className="frame shown-at-once fixed inset-0 z-50"
    >
      {({ isExiting }) => (
        <div className="scale" data-roomy={wide || undefined}>
          {/* The frame and the summary bar stay lit: the summary shows what
              the entry would leave. */}
          <div
            data-exiting={isExiting || undefined}
            className="sheet-overlay absolute inset-x-0 top-[calc(var(--u)*11.5)] bottom-0 medium:bottom-[calc(var(--u)*3.5)] medium:left-[calc(var(--u)*7.5)] wide:left-[calc(var(--u)*27.5)]"
          />
          <div
            className="pointer-events-none absolute inset-0 flex items-end overflow-hidden medium:bottom-[calc(var(--u)*3.5)] medium:left-[calc(var(--u)*7.5)] wide:left-[calc(var(--u)*27.5)]"
            // The panel stands on the on-screen keyboard, not behind it.
            style={keyboard === 0 ? undefined : { bottom: keyboard }}
          >
            <Modal className="sheet-panel pointer-events-auto flex max-h-[84dvh] w-full flex-col pt-1">
              <Dialog
                aria-label={t('shell.log.title')}
                className={cn(
                  'relative flex min-h-0 flex-col bg-canvas text-text outline-none',
                  'before:absolute before:inset-x-0 before:-top-1 before:h-1',
                  kindEdge[kind],
                )}
              >
                <LogForm
                  key={opening.id}
                  start={start}
                  onKind={setKind}
                  typedRef={typedRef}
                />
              </Dialog>
            </Modal>
          </div>
        </div>
      )}
    </ModalOverlay>
  );
}

function clock(timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date());
}

/** What the panel knows about the ledger; null until it is loaded. */
function usePanelContext(
  kind: EntryKind,
  note: string,
): (PanelContext & { readonly today: LocalDate }) | null {
  const { intoAccountId } = useCommandState();
  const accounts = useQuery(accountsQuery).data?.accounts;
  const categories = useQuery(categoriesQuery).data?.categories;
  const today = useQuery(todayQuery).data?.today;
  const settings = useQuery(ledgerSettingsQuery).data;
  const recent = useQuery(recentEntriesQuery(kind)).data?.transactions;
  // Older payees than the recent entries hold: ask for what is typed.
  const words = note.trim();
  const [asked, setAsked] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => {
      setAsked(words.length < 2 ? '' : words);
    }, 120);
    return () => {
      clearTimeout(timer);
    };
  }, [words]);
  const found = useQuery({
    ...recentEntriesQuery(kind, asked),
    enabled: asked !== '',
    placeholderData: keepPreviousData,
  }).data?.transactions;
  const lastUsed = useMemo(() => readLastUsed(deviceStorage()), []);
  return useMemo(() => {
    if (
      accounts === undefined ||
      categories === undefined ||
      today === undefined
    )
      return null;
    const entries: TransactionView[] = [
      ...(recent ?? []),
      ...(asked === '' ? [] : (found ?? [])),
    ];
    return {
      accounts,
      categories,
      today,
      lastUsed,
      recents: recentPayees(entries, kind, accounts, categories),
      now:
        settings?.entryTimes === 'prefill-now'
          ? clock(settings.timeZone)
          : null,
      intoAccountId,
      locale,
    };
  }, [
    accounts,
    categories,
    today,
    recent,
    asked,
    found,
    lastUsed,
    kind,
    settings,
    intoAccountId,
  ]);
}

type Tray = 'category' | 'day' | null;

/** A place an error can send the focus to. */
type Spot = 'amount' | 'note' | 'category' | 'day' | `field:${string}`;

function LogForm({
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
  // The suggestion the arrows are on. While a payee is typed the first match
  // is the one Enter takes; before that, only one the arrows went to.
  const [active, setActive] = useState(0);
  const [pointing, setPointing] = useState(false);
  const [tagsOpen, setTagsOpen] = useState(input.tagIds.length > 0);
  const [problem, setProblem] = useState<PanelProblem | null>(null);
  const [confirmed, setConfirmed] = useState<string | null>(null);
  const { log, isPending, error, clearError } = useLogEntry();
  const phone = useFrameWidth() < 600;
  const navigate = useNavigate();
  const id = useId();

  const busyRef = useRef(false);
  const form = useRef<HTMLFormElement>(null);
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
  const { preview, settled, ask } = usePreview(request);
  useEffect(() => {
    setPreview(preview?.leftToday ?? null);
  }, [preview]);

  // From a typed line: on to what is missing, once the ledger is there to
  // say what that is.
  const [placed, setPlaced] = useState(first.fromLine !== true);
  if (!placed && context !== null && resolved !== null) {
    setPlaced(true);
    const lacks =
      resolved.draft.categoryId === '' &&
      input.kind !== 'transfer' &&
      input.lines.length === 0;
    const known = suggestionsFor(input.note, context.recents, []).length > 0;
    if (input.amount !== '' && lacks && !known) setTray('category');
  }
  const goesOn = first.fromLine === true && first.input.amount !== '';
  useEffect(() => {
    if (!placed || !goesOn) return;
    (
      form.current?.querySelector<HTMLElement>(
        '[data-tray="category"] button',
      ) ?? noteInput.current
    )?.focus();
  }, [placed, goesOn]);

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
  const suggestions = suggestionsFor(input.note, context.recents, options);
  const searching = input.note.trim() !== '';
  const shownSuggestions = tray === null ? suggestions : [];
  const selected = searching
    ? Math.min(active, shownSuggestions.length - 1)
    : active;
  const usual = usualFor(input.note, context.recents);

  const patch = (next: Partial<PanelInput>) => {
    setInput((before) => ({ ...before, ...next }));
    setProblem(null);
    clearError();
  };
  const goTo = (spot: Spot) => {
    // After the render that opens what the focus goes to.
    requestAnimationFrame(() => {
      if (spot === 'amount') amountInput.current?.focus();
      else if (spot === 'note') noteInput.current?.focus();
      else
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
    clearError();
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

  const submit = async () => {
    // One Enter at a time, and none once it is logged: the panel takes a
    // moment to slide out.
    if (busyRef.current) return;
    if (!result.ok) {
      fail(result.problem);
      return;
    }
    busyRef.current = true;
    if (confirmed !== requestKey) {
      const answer = settled ? preview : await ask();
      if (answer?.needsConfirmation === true) {
        setConfirmed(requestKey);
        busyRef.current = false;
        return;
      }
    }
    const saved = await log({ body: result.request, monthly: input.monthly });
    if (!saved) {
      busyRef.current = false;
      return;
    }
    rememberChoice(deviceStorage(), draft);
    closeNewForm();
  };

  const take = (suggestion: Suggestion) => {
    setActive(0);
    if (suggestion.type === 'category') {
      // The words were the category, not a payee.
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
    noteInput.current?.focus();
  };

  const onAmountKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return;
    const kind = kindKeys[event.key];
    if (kind !== undefined && (input.amount === '' || kind === 'transfer')) {
      event.preventDefault();
      changeKind(kind);
      return;
    }
    // Letters are the payee's, so there is no need to move there first.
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
    if (error !== null) return error;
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

  const setSwitch = (name: ReturnType<typeof switchesFor>[number]) => {
    patch(toggle(input, name, draft.categoryId));
    if (name === 'people' && input.people === null)
      goTo('field:[data-log-part="people"] button, [data-log-field="person"]');
    if (name === 'categories' && input.lines.length === 0)
      goTo('field:[data-log-line="0"] button');
  };

  return (
    <form
      ref={form}
      noValidate
      autoComplete="off"
      aria-label={t('shell.log.title')}
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
      // On the way down: the account tiles keep Enter to themselves.
      onKeyDownCapture={(event) => {
        if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return;
        event.preventDefault();
        event.stopPropagation();
        void submit();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && tray !== null) {
          // Escape goes back one step: the open tray first.
          event.stopPropagation();
          setTray(null);
          goTo('note');
        }
      }}
      className="flex min-h-0 flex-col"
    >
      <div className="flex h-strip shrink-0 items-stretch bg-chrome">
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
            />
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-2 p-3 wide:min-h-52 wide:pl-0">
            <div className="flex h-10 gap-px bg-chrome">
              <input
                ref={noteInput}
                role="combobox"
                aria-label={t('shell.log.payee')}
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
                placeholder={t(
                  `shell.log.${phone ? 'payeeHintShort' : 'payeeHint'}.${input.kind}`,
                )}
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
                className="field h-full min-w-0 flex-1 px-2 text-big placeholder:text-text-muted"
              />
              {input.lines.length > 0 ? null : (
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
                      <span className="truncate">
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
                  goTo('note');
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
                  goTo('note');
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
                  searching ? 'shell.log.matches' : 'shell.log.recent',
                )}
                className="grid min-h-13 grid-cols-3 content-start gap-1 compact:min-h-6 compact:grid-cols-2"
              >
                {shownSuggestions.map((suggestion, index) => (
                  <SuggestionCell
                    key={
                      suggestion.type === 'payee'
                        ? payeeKey(suggestion.recent.note)
                        : suggestion.id
                    }
                    id={optionId(index)}
                    suggestion={suggestion}
                    isActive={index === pointed}
                    mark={(categoryId) => (
                      <CategoryMark id={categoryId} styles={styles} />
                    )}
                    onTake={() => {
                      take(suggestion);
                    }}
                  />
                ))}
                {shownSuggestions.length > 0 ? null : (
                  <p className="col-span-full truncate text-text-muted">
                    {usual === undefined
                      ? searching &&
                        draft.categoryId === '' &&
                        input.lines.length === 0
                        ? t('shell.log.newPayee')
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
              <div className="w-52">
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

            <div className="flex flex-wrap gap-x-6">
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
              {switchesFor(input.kind).map((name) => (
                <PanelSwitch
                  key={name}
                  isOn={
                    name === 'people'
                      ? input.people !== null
                      : name === 'categories'
                        ? input.lines.length > 0
                        : input[name]
                  }
                  onChange={() => {
                    setSwitch(name);
                  }}
                >
                  {t(`shell.log.switches.${name}`)}
                </PanelSwitch>
              ))}
              {input.kind === 'transfer' || input.people !== null ? null : (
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
            </div>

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
                  input.foreign.trim() === '' ? currency : input.foreignCurrency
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
      </OverlayScrollbar>

      <div className="flex min-h-cmd shrink-0 items-stretch bg-chrome compact:min-h-12">
        <div
          id={`${id}-status`}
          className="flex min-w-0 flex-1 flex-wrap content-center items-center gap-x-4 py-1 pl-pad"
        >
          {problemText === null ? (
            <Outcome
              preview={preview}
              input={input}
              needsCategory={
                draft.categoryId === '' &&
                input.kind === 'expense' &&
                input.lines.length === 0
              }
              asked={confirmed !== null && confirmed === requestKey}
              phone={phone}
            />
          ) : (
            <p role="alert" className="text-negative">
              {problemText}
            </p>
          )}
        </div>
        <Button
          kind="primary"
          type="submit"
          isDisabled={isPending}
          className="h-auto px-6"
        >
          {isPending
            ? t('quickEntry.saving')
            : confirmed !== null && confirmed === requestKey
              ? t('shell.log.logAnyway')
              : t('shell.log.logIt')}
          <span className="compact:hidden" aria-hidden="true">
            [enter]
          </span>
        </Button>
      </div>
    </form>
  );
}
