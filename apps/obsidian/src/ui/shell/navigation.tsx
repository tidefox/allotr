import { Link } from '@tanstack/react-router';
import { Logo } from '@/components/pixels';
import { useFrameWidth } from '@/components/use-frame-width';
import { cn } from '@/lib/utils';
import { t } from '@/messages/t';
import { navItems, settingsItem } from '../nav-items.ts';
import { screenIcons } from './icons.ts';
import { SidebarAccounts } from './sidebar-accounts.tsx';

// Phone: a bottom tab bar. 600–999: a rail of icons, 7 cubes wide. From
// 1000: a sidebar, 27 cubes. All three render from `navItems`, and `1`–`5`
// jump to the same entries (docs/ui.md §3, §5). The pieces sit in the shell
// grid's row tracks:
//   logo          = summary bar row
//   first nav row = title strip row
//   settings row  = command line row

const itemClass =
  'group press flex min-w-0 items-center justify-center bg-canvas aria-[current=page]:bg-primary aria-[current=page]:font-semibold aria-[current=page]:text-on-primary aria-[current=page]:hover:bg-primary-hover';

const sideClass =
  'medium:shrink-0 medium:flex-row wide:justify-start wide:gap-3 wide:px-pad';

function Key({ children }: { children: string }) {
  return (
    <kbd
      aria-hidden="true"
      className="ml-auto hidden text-text-muted group-aria-[current=page]:text-on-primary wide:inline"
    >
      {children}
    </kbd>
  );
}

// The tab bar shows the short label and the rail none; the link is still
// named in full for assistive technology, as the sidebar shows it.
export function Navigation() {
  const wide = useFrameWidth() >= 1000;
  const SettingsIcon = screenIcons.settings;
  return (
    <>
      <div
        data-slot="logo"
        className="hidden bg-canvas medium:col-start-1 medium:row-start-1 medium:flex"
      >
        <Link
          to="/"
          aria-label={t('shell.logo')}
          className="press flex flex-1 items-center justify-center"
        >
          <Logo short={!wide} />
        </Link>
      </div>
      <div className="col-start-1 row-start-5 flex min-h-0 min-w-0 flex-col gap-1 medium:row-span-2 medium:row-start-2">
        <nav
          aria-label={t('nav.label')}
          data-slot="nav"
          className="grid shrink-0 grid-cols-5 bg-canvas medium:flex medium:flex-col medium:gap-1 medium:bg-chrome"
        >
          {navItems.map((item, index) => {
            const Icon = screenIcons[item.key];
            return (
              <Link
                key={item.to}
                to={item.to}
                activeOptions={{ exact: item.to === '/' }}
                className={cn(
                  itemClass,
                  'h-tab flex-col medium:h-strip',
                  sideClass,
                )}
              >
                <Icon className="size-4 shrink-0" />
                <span
                  aria-hidden="true"
                  className="max-w-full truncate medium:hidden"
                >
                  {t(item.short)}
                </span>
                <span className="sr-only wide:not-sr-only wide:truncate">
                  {t(item.label)}
                </span>
                <Key>{String(index + 1)}</Key>
              </Link>
            );
          })}
        </nav>
        {wide ? (
          <SidebarAccounts />
        ) : (
          <div className="flex-1 bg-canvas compact:hidden" />
        )}
      </div>
      <div
        data-slot="settings"
        className="hidden medium:col-start-1 medium:row-start-4 medium:flex"
      >
        <Link
          to={settingsItem.to}
          aria-label={t(settingsItem.label)}
          className={cn(itemClass, sideClass, 'flex-1')}
        >
          <SettingsIcon className="size-4 shrink-0" />
          <span aria-hidden="true" className="hidden truncate wide:inline">
            {t(settingsItem.label)}
          </span>
          <Key>,</Key>
        </Link>
      </div>
    </>
  );
}
