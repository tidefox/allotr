import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { Button as AriaButton, Input, TextField } from 'react-aria-components';
import { Amount } from '@/components/amount';
import { accentClass, Button, stripButtonClass } from '@/components/buttons';
import { MenuButton, MenuRadioItem } from '@/components/menu';
import { ReplyLine, ResultLine } from '@/components/states';
import { useFrameWidth } from '@/components/use-frame-width';
import {
  bodyFromLine,
  canOpenPanel,
  inputFromLine,
} from '@/features/quick-entry/from-line';
import { linePreviewRequest, usePreview } from '@/features/quick-entry/preview';
import { deviceStorage, readLastUsed } from '@/features/quick-entry/last-used';
import {
  IconAddLine,
  IconArrowDownLine,
  IconArrowLeftRightLine,
  IconArrowUpLine,
  IconWallet3Line,
} from '@/generated/icons';
import { formatMoney } from '@/lib/format-money';
import {
  accountsQuery,
  categoriesQuery,
  ledgerSettingsQuery,
  todayQuery,
} from '@/lib/ledger';
import { errorMessage } from '@/lib/problem';
import { cn } from '@/lib/utils';
import { t } from '@/messages/t';
import { enterDoes, hasGuess } from './command/line-text.ts';
import { LogPanel } from './command/log-panel.tsx';
import { NewFormHost } from './command/new-forms.tsx';
import { Palette } from './command/palette.tsx';
import { useReading } from './command/parsed-line.ts';
import { ReadingLine } from './command/reading-line.tsx';
import { recentEntriesQuery } from './command/recent-entries.ts';
import {
  dismissLogged,
  dropUnlogged,
  openUnlogged,
  dismissNote,
  openLogPanel,
  openNewForm,
  openPalette,
  registerCommandInput,
  setIntoAccount,
  useCommandState,
} from './command/store.ts';
import { useLogEntry, useUndoLogged } from './command/use-log.ts';

// The command line (docs/ui.md §3). A typed line is read as it is typed
// (GET /v1/parse) and the reading shows above it; Enter logs a line that is
// complete, Tab goes on in the log panel. The root keeps the shell grid
// placement: the same row as the settings row, `--h-cmd` tall.

const locale = 'en';

/** Where a form that cannot be typed yet is done instead. */
const instead = {
  repay: '/budget/ious',
  balance: '/accounts',
  payday: '/settings/money',
  rate: '/settings/money',
  undo: '/transactions',
} as const;

export function CommandLine() {
  const { intoAccountId, logged, lastLogged, note, unlogged } =
    useCommandState();
  const navigate = useNavigate();
  const phone = useFrameWidth() < 600;
  const accounts = useQuery({ ...accountsQuery });
  const today = useQuery({ ...todayQuery });
  // The log panel needs these; asked for now, it opens with everything there.
  useQuery({ ...categoriesQuery });
  useQuery({ ...ledgerSettingsQuery });
  useQuery({ ...recentEntriesQuery('expense') });

  const section = useRef<HTMLElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [line, setLine] = useState('');
  const [refused, setRefused] = useState(false);
  const [focused, setFocused] = useState(false);
  const { log, isPending, error, clearError } = useLogEntry();
  const undo = useUndoLogged();

  useEffect(() => {
    registerCommandInput(input.current);
    return () => {
      registerCommandInput(null);
    };
  }, []);

  const open = (accounts.data?.accounts ?? []).filter((a) => !a.archived);
  const into = open.find((a) => a.id === intoAccountId);
  const kind = line.trimStart().startsWith('+') ? 'income' : 'expense';
  // Read again after each entry: it may have changed what was used last.
  const lastUsed = useMemo(
    () => readLastUsed(deviceStorage()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lastLogged],
  );
  const lastAccount =
    open.find((a) => a.id === lastUsed[kind]?.accountId) ??
    open.find((a) => a.budgetGroup === 'on') ??
    open[0];
  const { parsed, isCurrent, read } = useReading(
    line,
    (into ?? lastAccount)?.id,
  );

  // What a complete line would leave today, as the log panel shows it.
  const { preview, settled } = usePreview(
    linePreviewRequest(parsed === null ? null : bodyFromLine(parsed)),
    isPending,
  );

  const change = (next: string) => {
    setLine(next);
    setRefused(false);
    clearError();
    dismissNote();
  };
  const fail = (failure: unknown) => {
    setRefused(true);
    setReadError(errorMessage(failure));
  };
  const [readError, setReadError] = useState<string | null>(null);

  // The line stays until its entry is in the ledger, so closing the panel
  // loses nothing.
  const handedOver = useRef(false);
  useEffect(() => {
    if (!handedOver.current) return;
    handedOver.current = false;
    setLine('');
  }, [lastLogged]);

  const goInstead = (form: string) => {
    if (form === 'lend' || form === 'borrow') openNewForm('iou');
    else if (form === 'undo' && lastLogged !== null) void undo();
    else if (form in instead)
      void navigate({ href: instead[form as keyof typeof instead] });
    else return;
    setLine('');
  };

  const enter = async () => {
    // Nothing to do on an empty line: a second Enter after logging lands here.
    if (line.trim() === '' || isPending) return;
    setReadError(null);
    const seen = isCurrent;
    let reading;
    try {
      reading = await read(line);
    } catch (failure) {
      fail(failure);
      return;
    }
    // Typing went on while the line was read: the Enter was for the old one.
    if (input.current !== null && input.current.value !== line) return;
    switch (enterDoes(reading)) {
      case 'log': {
        // A shortened name is logged only once its full name was on screen.
        if (hasGuess(reading) && !seen) return;
        const body = bodyFromLine(reading);
        if (body === null) return;
        // What was typed while it was saved is the next line: it stays.
        if (await log({ body }))
          setLine((now) =>
            now.startsWith(line) ? now.slice(line.length).trimStart() : now,
          );
        return;
      }
      case 'check':
      case 'pick':
      case 'open':
        handedOver.current = true;
        openLogPanel(inputFromLine(reading, locale));
        return;
      case 'go':
        if (reading.form !== null) goInstead(reading.form);
        return;
      default:
        setRefused(true);
    }
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    if (
      event.key !== 'Tab' ||
      event.shiftKey ||
      event.ctrlKey ||
      event.altKey ||
      event.metaKey ||
      line.trim() === '' ||
      event.target !== input.current
    )
      return;
    // Tab on a typed line goes on in the panel; on an empty one it is Tab.
    event.preventDefault();
    const typed = line;
    read(typed).then((reading) => {
      if (input.current?.value !== typed) return;
      if (!canOpenPanel(reading)) return;
      handedOver.current = true;
      openLogPanel(inputFromLine(reading, locale));
    }, fail);
  };

  const answers = useRef<HTMLDivElement>(null);
  const keepFocus = () => {
    if (answers.current?.matches(':focus-within') === true)
      section.current?.focus();
  };

  const failure = error ?? readError;
  const [waiting] = unlogged;
  const insteadOf = (form: string | null): string | null => {
    if (form === 'undo' && lastLogged !== null)
      return t('shell.line.instead.undoLast', {
        amount: formatMoney(lastLogged.amount, 'symbol', locale).replace(
          '-',
          '−',
        ),
      });
    switch (form) {
      case 'lend':
      case 'borrow':
      case 'repay':
      case 'balance':
      case 'payday':
      case 'rate':
      case 'undo':
        return t(`shell.line.instead.${form}`);
      default:
        return null;
    }
  };

  return (
    <section
      ref={section}
      // Takes the focus from an answer that goes away, so that it stays in the
      // app and the keys go on working.
      tabIndex={-1}
      aria-label={t('shell.slots.command')}
      data-slot="command"
      className="relative col-start-1 row-start-4 flex outline-none h-cmd min-w-0 items-stretch gap-1 medium:col-start-2"
    >
      <div
        ref={answers}
        className="absolute inset-x-0 bottom-full z-10 mb-1 flex flex-col gap-1 empty:hidden"
      >
        {waiting === undefined ? null : (
          <ReplyLine
            onDismiss={() => {
              dropUnlogged(waiting);
            }}
            dismissAfterMs={null}
          >
            <span className="min-w-0 flex-1 py-1 text-negative wrap-anywhere">
              {t(
                waiting.returned.error === undefined
                  ? 'shell.log.notLoggedSetAside'
                  : 'shell.log.notLogged',
                {
                  entry: [waiting.panelInput.amount, waiting.panelInput.note]
                    .filter((part) => part !== '')
                    .join(' '),
                  reason: waiting.returned.error ?? '',
                },
              )}
            </span>
            <Button
              kind="bare"
              className="hover:bg-canvas"
              onPress={() => {
                openUnlogged(waiting);
              }}
            >
              {t('shell.log.reopen')}
            </Button>
            <Button
              kind="bare"
              className="text-text-muted hover:bg-canvas"
              onPress={() => {
                keepFocus();
                dropUnlogged(waiting);
              }}
            >
              {t('shell.command.dismiss')}
            </Button>
          </ReplyLine>
        )}
        {logged === null ? null : (
          <ResultLine
            icon={
              logged.kind === 'income' ? (
                <IconArrowUpLine className="size-4 shrink-0 text-positive" />
              ) : logged.kind === 'transfer' ? (
                <IconArrowLeftRightLine className="size-4 shrink-0" />
              ) : (
                <IconArrowDownLine className="size-4 shrink-0 text-negative" />
              )
            }
            amount={<Amount amount={logged.amount} kind={logged.kind} />}
            account={[logged.categoryLabel, logged.accountName]
              .filter((part) => part !== null)
              .join(' · ')}
            left={
              today.data === undefined ? null : (
                <>
                  <Amount
                    amount={today.data.leftToday}
                    // Until it is read again it is from before the entry.
                    {...(today.isFetching
                      ? { className: 'text-text-muted' }
                      : {})}
                  />{' '}
                  <span className="text-text-muted">
                    {t('shell.command.left')}
                  </span>
                </>
              )
            }
            undoLabel={t('shell.command.undo')}
            onUndo={() => {
              keepFocus();
              void undo(logged);
            }}
            onDismiss={() => {
              keepFocus();
              dismissLogged();
            }}
          />
        )}
        {note === null ? null : (
          <ReplyLine
            key={note.text}
            onDismiss={() => {
              keepFocus();
              dismissNote();
            }}
            // One that offers a way on waits for the answer.
            dismissAfterMs={note.action === undefined ? 8000 : 60_000}
            wraps={note.decline !== undefined}
          >
            <span
              className={cn(
                'min-w-0 flex-1 py-1 wrap-anywhere',
                note.decline !== undefined && 'compact:basis-full',
              )}
            >
              {note.text}
            </span>
            {note.action === undefined ? null : (
              <>
                <Button
                  kind="bare"
                  className="hover:bg-canvas"
                  onPress={() => {
                    keepFocus();
                    dismissNote();
                    note.action?.run();
                  }}
                >
                  {note.action.label}
                </Button>
                <Button
                  kind="bare"
                  className="text-text-muted hover:bg-canvas"
                  onPress={() => {
                    keepFocus();
                    dismissNote();
                    note.decline?.run();
                  }}
                >
                  {note.decline?.label ?? t('shell.command.dismiss')}
                </Button>
              </>
            )}
          </ReplyLine>
        )}
        {parsed === null || parsed.status === 'empty' ? null : (
          <ReadingLine
            line={line}
            parsed={parsed}
            refused={refused}
            left={preview?.leftToday.after ?? null}
            leftIsStale={!(settled && isCurrent)}
            insteadLabel={insteadOf(parsed.form)}
            onFix={(next) => {
              change(next);
              input.current?.focus();
            }}
            onInstead={() => {
              if (parsed.form !== null) goInstead(parsed.form);
            }}
          />
        )}
        {failure === null || line === '' ? null : (
          <p
            role="alert"
            className="bg-card px-pad py-2 text-negative wrap-anywhere"
          >
            {t('shell.line.failed', { reason: failure })}
          </p>
        )}
      </div>
      <form
        className="field-pane flex min-w-0 flex-1 items-stretch bg-canvas"
        // Here and not on the field, which would keep Escape to itself.
        onKeyDown={onKeyDown}
        onSubmit={(event) => {
          event.preventDefault();
          void enter();
        }}
      >
        {phone ? (
          <AriaButton
            aria-label={t('shell.palette.open')}
            aria-haspopup="dialog"
            onPress={openPalette}
            className="press flex w-10 shrink-0 items-center justify-center font-bold text-primary"
          >
            ›
          </AriaButton>
        ) : (
          <span
            aria-hidden="true"
            className="flex items-center pr-2 pl-pad font-bold text-primary"
          >
            ›
          </span>
        )}
        <TextField
          aria-label={t('shell.command.label')}
          value={line}
          onChange={change}
          onFocusChange={setFocused}
          className="flex min-w-0 flex-1"
        >
          <Input
            ref={input}
            placeholder={t('shell.command.input')}
            autoComplete="off"
            autoCapitalize="off"
            enterKeyHint="done"
            spellCheck={false}
            className="h-full w-full min-w-0 truncate bg-transparent outline-none placeholder:text-text-muted"
          />
        </TextField>
        <span
          data-key-hints
          className="hidden shrink-0 items-center px-pad whitespace-nowrap text-text-muted medium:flex"
        >
          {line.trim() === ''
            ? focused
              ? null
              : t('shell.command.hint')
            : t('shell.command.hintTyping')}
        </span>
      </form>
      <MenuButton
        variant="strip"
        side="top"
        icon={IconWallet3Line}
        label={t('shell.command.into')}
        value={into?.name ?? t('shell.command.intoDefault')}
        title={t('shell.command.intoTitle')}
        selectionMode="single"
        selectedKeys={new Set([into?.id ?? 'default'])}
        onSelectionChange={(keys) => {
          const [first] = keys === 'all' ? [] : [...keys];
          setIntoAccount(
            typeof first === 'string' && first !== 'default' ? first : null,
          );
        }}
        className="max-w-48"
      >
        <MenuRadioItem id="default" label={t('shell.command.intoDefault')} />
        {open.map((account) => (
          <MenuRadioItem
            key={account.id}
            id={account.id}
            label={account.name}
            named
            detail={<Amount amount={account.balance} locale={locale} />}
          />
        ))}
      </MenuButton>
      <AriaButton
        aria-label={t('shell.command.logTitle')}
        aria-haspopup="dialog"
        onPress={() => {
          openNewForm('expense');
        }}
        className={cn(stripButtonClass, accentClass, 'min-w-12')}
      >
        <IconAddLine className="size-4 shrink-0" />
        <span className="compact:hidden">{t('shell.command.log')}</span>
        <span data-key-hints aria-hidden="true" className="narrow:hidden">
          [n]
        </span>
      </AriaButton>
      <LogPanel />
      <Palette />
      <NewFormHost />
    </section>
  );
}
