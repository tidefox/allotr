import { useQuery } from '@tanstack/react-query';
import { Link, useLocation } from '@tanstack/react-router';
import { Button as AriaButton } from 'react-aria-components';
import { useFrameWidth } from '@/components/use-frame-width';
import { formatTerminalDay } from '@/features/today/format';
import { todayQuery } from '@/lib/ledger';
import { cn } from '@/lib/utils';
import { t } from '@/messages/t';
import {
  navItems,
  settingsItem,
  subTabs,
  type ScreenKey,
  type SubTab,
  type SubTabScreen,
} from '../nav-items.ts';
import { IconSettings3Line } from '@/generated/icons';
import { openPalette } from './command/store.ts';
import { screenIcons } from './icons.ts';
import { SubTabs } from './sub-tabs.tsx';
import { isoWeek } from './summary-math.ts';

const locale = 'en';

/** The screen a path belongs to. */
export function screenOf(pathname: string): ScreenKey {
  if (pathname.startsWith(settingsItem.to)) return 'settings';
  const match = navItems
    .filter((item) => item.to !== '/')
    .find((item) => pathname === item.to || pathname.startsWith(`${item.to}/`));
  return match?.key ?? 'dashboard';
}

function hasSubTabs(screen: ScreenKey): screen is SubTabScreen {
  return screen in subTabs;
}

/** Where a sub-tab lives. Accounts' first sub-tab is the bare path. */
export function subTabPath(screen: SubTabScreen, sub: string): string {
  if (screen === 'accounts')
    return sub === 'all' ? '/accounts' : `/accounts/${sub}`;
  return `/${screen}/${sub}`;
}

/**
 * Sub-tabs a phone leaves out of the strip, by path, and the tab that links
 * to each and stays selected while it is open.
 */
const foldedInto: Readonly<Record<string, string>> = {
  '/budget/cover-order': '/budget/budgets',
};

/** The sub-tabs the strip shows, in order. */
export function shownSubTabs(
  screen: SubTabScreen,
  compact: boolean,
): readonly SubTab<SubTabScreen>[] {
  const all: readonly SubTab<SubTabScreen>[] = subTabs[screen];
  return compact
    ? all.filter((sub) => !(subTabPath(screen, sub) in foldedInto))
    : all;
}

const label = {
  dashboard: 'nav.dashboard',
  accounts: 'nav.accounts',
  transactions: 'nav.transactions',
  budget: 'nav.budget',
  reports: 'nav.reports',
  settings: 'nav.settings',
} as const satisfies Record<ScreenKey, Parameters<typeof t>[0]>;

/** A page that belongs to a sub-tab without having one, as that sub-tab's. */
export function tabPathOf(pathname: string): string {
  return pathname.startsWith(`${settingsItem.to}/themes/`)
    ? subTabPath('settings', 'app')
    : pathname;
}

// The title strip (docs/ui.md §3): the screen's icon and name, then its
// sub-tabs as route links (selected = filled `primary`) or, on the
// dashboard, the day's context line. A screen's own controls (search,
// period, filter) mount into `#strip-controls` through `StripControls`. On
// phones the name is hidden and a gear opens Settings; beside sub-tabs the icon
// goes too, so that every tab fits (the tab bar already says which screen it is).
// From 600 px it ends with the button of the command palette; a phone has `›`.
export function TitleStrip() {
  const { pathname } = useLocation();
  const screen = screenOf(pathname);
  const Icon = screenIcons[screen];
  const compact = useFrameWidth() < 600;
  return (
    <div
      data-slot="strip"
      className="col-start-1 row-start-2 flex h-strip min-w-0 items-stretch gap-1 medium:col-start-2"
    >
      <div
        className={cn(
          'flex min-w-0 shrink items-center gap-2 bg-canvas px-pad font-semibold',
          hasSubTabs(screen) && 'compact:sr-only',
        )}
      >
        <Icon aria-hidden="true" className="size-4 shrink-0 text-primary" />
        <h1 className="truncate compact:sr-only">{t(label[screen])}</h1>
      </div>
      {hasSubTabs(screen) ? (
        <SubTabs
          items={shownSubTabs(screen, compact).map((sub) => {
            const to = subTabPath(screen, sub);
            return {
              key: sub,
              label: t(`shell.tabs.${sub}`),
              to,
              active:
                tabPathOf(pathname) === to ||
                (compact && foldedInto[pathname] === to) ||
                (screen === 'accounts' &&
                  sub === 'all' &&
                  pathname === '/accounts'),
            };
          })}
        />
      ) : screen === 'dashboard' ? (
        <StripContext compact={compact} />
      ) : null}
      <div
        id="strip-controls"
        className={cn(
          'flex min-w-0 items-stretch gap-1 empty:hidden',
          // With no sub-tabs or context line, a screen's controls (search)
          // take the room left after the name.
          !hasSubTabs(screen) && screen !== 'dashboard' && 'flex-1 justify-end',
        )}
      />
      <AriaButton
        aria-label={t('shell.palette.open')}
        aria-haspopup="dialog"
        onPress={openPalette}
        className="press flex shrink-0 items-center gap-2 bg-canvas px-pad text-text-muted hover:text-text compact:hidden"
      >
        <span className="narrow:hidden">{t('shell.palette.button')}</span>
        <span aria-hidden="true">[:]</span>
      </AriaButton>
      <Link
        to={settingsItem.to}
        aria-label={t('nav.settings')}
        className="press flex min-w-8 items-center justify-center bg-canvas medium:hidden"
      >
        <IconSettings3Line className="size-4" />
      </Link>
    </div>
  );
}

/** "fri oct 09 · week 41 · payday fri oct 23", counted from dates; no week on a phone. */
function StripContext({ compact }: { compact: boolean }) {
  const today = useQuery({ ...todayQuery }).data;
  return (
    <p className="flex min-w-0 flex-1 items-center bg-canvas px-pad text-text-muted">
      <span className="truncate">
        {today === undefined
          ? null
          : t(compact ? 'shell.strip.contextShort' : 'shell.strip.context', {
              date: formatTerminalDay(today.today, locale),
              week: isoWeek(today.today),
              payday: formatTerminalDay(today.cycleEnd, locale),
            })}
      </span>
    </p>
  );
}
