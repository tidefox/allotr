import {
  setupSteps,
  type SetupState,
  type SetupStep,
  type TodayView,
} from '@allotr/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/buttons';
import { Stack, Tile } from '@/components/layout';
import { PixelAmount } from '@/components/pixels';
import { formatLongDay } from '@/features/today/format';
import { accountsQuery, ledgerSettingsQuery, todayQuery } from '@/lib/ledger';
import { errorMessage } from '@/lib/problem';
import { billsQuery } from '@/lib/settings';
import {
  afterStep,
  followingStep,
  nextStep,
  previousStep,
  saveSetup,
  setupQuery,
} from '@/lib/setup';
import { cn } from '@/lib/utils';
import { t } from '@/messages/t';
import { FormMessage } from '@/components/form-message';
import {
  AccountsStep,
  BillsStep,
  PaydayStep,
  RegionStep,
} from './setup-steps.tsx';

function useSaveSetup() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: saveSetup,
    onSuccess: (saved) => {
      queryClient.setQueryData(setupQuery.queryKey, saved);
    },
  });
}

/** One question per step in a narrow column, with controls 5 cubes tall. */
const columnClass =
  'flex max-w-[calc(var(--u)*64)] flex-col pt-2 pb-4 [--h-field:calc(var(--u)*5)] [--h-hit:calc(var(--u)*5)]';

/** A block of cubes per step, filled up to the one on screen. */
function Progress({ done }: { done: number }) {
  return (
    <span aria-hidden="true" className="flex gap-1">
      {setupSteps.map((step, index) => (
        <span
          key={step}
          className={cn(
            'cubes h-2 w-8',
            index < done ? 'bg-primary' : 'bg-outline-variant',
          )}
        />
      ))}
    </span>
  );
}

/** Puts the start of a step at the top of whatever scrolls it. */
function scrollToTop(element: HTMLElement) {
  for (let el = element.parentElement; el !== null; el = el.parentElement)
    if (/auto|scroll/.test(getComputedStyle(el).overflowY)) {
      el.scrollTop = 0;
      return;
    }
}

// The end of setup (spec §11.7): the first daily number, with the days to
// payday under it. The figure is the server's.
function FirstNumber({
  today,
  locale,
  onGo,
}: {
  today: TodayView;
  locale: string;
  onGo: () => void;
}) {
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    body.current?.focus();
  }, []);
  return (
    <Stack className="min-h-full">
      <Tile title={t('setup.title')} primary>
        <div
          ref={body}
          role="group"
          tabIndex={-1}
          aria-label={t('setup.reveal.title')}
          className={cn(columnClass, 'gap-4 outline-none')}
        >
          <Progress done={setupSteps.length} />
          <h2 className="text-big">{t('setup.reveal.title')}</h2>
          <div data-testid="first-number">
            <PixelAmount
              amount={today.leftToday}
              locale={locale}
              className="text-hero-ok"
            />
          </div>
          <p>
            {today.overdue
              ? t('cycle.overdue')
              : t('cycle.payday', {
                  date: formatLongDay(today.cycleEnd, locale),
                  count: today.daysLeft,
                })}
          </p>
          <p className="font-ui text-text-muted">{t('setup.reveal.intro')}</p>
          <div>
            <Button kind="primary" className="px-4" onPress={onGo}>
              {t('setup.reveal.go')}
            </Button>
          </div>
        </div>
      </Tile>
    </Stack>
  );
}

// Setup after first sign-in (FR-W7): currency and region, payday, spending
// accounts, savings, bills, then Today with a first daily number. Progress
// is saved after every step, so signing in again resumes where it stopped, and
// a step once shown stays mounted, so going back and forth loses nothing typed.
// It renders in the shell's content, so the rest of the app stays reachable.
export function SetupScreen() {
  const setup = useQuery(setupQuery);
  const settings = useQuery(ledgerSettingsQuery);
  const today = useQuery(todayQuery);
  const accounts = useQuery(accountsQuery);
  const bills = useQuery(billsQuery);
  const save = useSaveSetup();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const stepBody = useRef<HTMLDivElement>(null);
  const [announcement, setAnnouncement] = useState('');
  // A step the user went Back to; otherwise the first one not handled.
  const [viewing, setViewing] = useState<SetupStep | null>(null);
  const step =
    setup.data === undefined ? null : (viewing ?? nextStep(setup.data));
  const shown = useRef<SetupStep | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [visited, setVisited] = useState<readonly SetupStep[]>([]);
  if (step !== null && !visited.includes(step)) setVisited([...visited, step]);

  // A new step takes focus, and its label says where the user is.
  useEffect(() => {
    if (step === null) return;
    const body = stepBody.current;
    if (body !== null && shown.current !== null && shown.current !== step) {
      scrollToTop(body);
      body.focus({ preventScroll: true });
    }
    shown.current = step;
  }, [step]);

  if (revealed && settings.data !== undefined && today.data !== undefined)
    return (
      <FirstNumber
        today={today.data}
        locale={settings.data.locale}
        onGo={() => {
          void navigate({ to: '/' });
        }}
      />
    );

  if (
    setup.data === undefined ||
    settings.data === undefined ||
    today.data === undefined ||
    accounts.data === undefined ||
    bills.data === undefined ||
    step === null
  ) {
    const failed = [setup, settings, today, accounts, bills].find(
      (query) => query.isError,
    );
    return (
      <Stack className="min-h-full">
        <Tile title={t('setup.title')} primary>
          {failed === undefined ? (
            <p role="status" className="py-2 font-ui text-text-muted">
              {t('setup.loading')}
            </p>
          ) : (
            <div role="alert" className="flex items-center gap-2 py-2">
              <span className="text-negative">
                {errorMessage(failed.error)}
              </span>
              <Button
                onPress={() => {
                  void failed.refetch();
                }}
              >
                {t('errors.retry')}
              </Button>
            </div>
          )}
        </Tile>
      </Stack>
    );
  }

  const state = setup.data;
  // Finishing the last step shows the first number; skipping the rest
  // goes straight to Today.
  const go = (next: SetupState, reveal: boolean) => {
    save.mutate(next, {
      onSuccess: (saved) => {
        if (!saved.finished) {
          // Moving on from a step reached with Back shows the one after it.
          if (viewing !== null) setViewing(followingStep(step));
          return;
        }
        if (!reveal) {
          void navigate({ to: '/' });
          return;
        }
        void queryClient
          .invalidateQueries({ queryKey: todayQuery.queryKey })
          .then(() => {
            setRevealed(true);
          });
      },
    });
  };
  const handled = () => {
    setAnnouncement('');
    go(afterStep(state, step), true);
  };
  // The form folds away, so the step starts again from its top.
  const added = (message: string) => {
    setAnnouncement(message);
    const body = stepBody.current;
    if (body === null) return;
    scrollToTop(body);
    body.focus({ preventScroll: true });
  };
  const before = previousStep(step);
  const props = {
    busy: save.isPending,
    onNext: handled,
    onSkip: handled,
    onBack:
      before === null
        ? undefined
        : () => {
            setAnnouncement('');
            save.reset();
            setViewing(before);
          },
  };
  const number = setupSteps.indexOf(step) + 1;
  const stepName = t('setup.step', {
    n: number,
    total: setupSteps.length,
    title: t(`setup.${step}.title`),
  });
  const fields: Record<SetupStep, () => ReactNode> = {
    region: () => (
      <RegionStep
        settings={settings.data}
        detect={!state.handled.includes('region')}
        {...props}
      />
    ),
    payday: () => <PaydayStep settings={settings.data} {...props} />,
    spending: () => accountsStep('on'),
    savings: () => accountsStep('off'),
    bills: () => (
      <BillsStep
        bills={bills.data.bills}
        accounts={accounts.data.accounts}
        locale={settings.data.locale}
        onAnnounce={added}
        {...props}
      />
    ),
  };
  const accountsStep = (group: 'on' | 'off') => (
    <AccountsStep
      // A new account starts in the currency chosen in the first step.
      key={settings.data.defaultCurrency}
      group={group}
      accounts={accounts.data.accounts}
      settings={settings.data}
      today={today.data.today}
      onAnnounce={added}
      {...props}
    />
  );

  return (
    <Stack className="min-h-full">
      <Tile title={t('setup.title')} primary>
        <div
          ref={stepBody}
          role="group"
          tabIndex={-1}
          aria-label={stepName}
          className={cn(columnClass, 'gap-4 outline-none')}
        >
          <div>
            <Progress done={number} />
            <p className="mt-1 text-text-muted">{stepName}</p>
          </div>
          <div>
            <h2 className="text-big">{t(`setup.${step}.question`)}</h2>
            <p className="mt-1 font-ui text-text-muted">
              {t(`setup.${step}.intro`)}
            </p>
          </div>
          <p aria-live="polite" className="sr-only">
            {announcement}
          </p>
          {setupSteps
            .filter((each) => each === step || visited.includes(each))
            .map((each) => (
              <div key={each} hidden={each !== step}>
                {fields[each]()}
              </div>
            ))}
          <FormMessage
            message={save.isError ? errorMessage(save.error) : null}
          />
        </div>
        <div className="-mx-pad border-t-2 px-pad pt-2">
          <Button
            kind="bare"
            className="px-0 [--h-hit:calc(var(--u)*5)]"
            isDisabled={save.isPending}
            aria-describedby="setup-skip-rest-hint"
            onPress={() => {
              go({ ...state, finished: true }, false);
            }}
          >
            {t('setup.skipRest')}
          </Button>
          <p
            id="setup-skip-rest-hint"
            className="max-w-prose font-ui text-text-muted"
          >
            {t(step === 'region' ? 'setup.importHint' : 'setup.skipRestHint')}
          </p>
        </div>
      </Tile>
    </Stack>
  );
}
