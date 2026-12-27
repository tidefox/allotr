import { Link } from '@tanstack/react-router';
import { cn } from '@/lib/utils';
import { t } from '@/messages/t';

export type SubTabItem = Readonly<{
  key: string;
  label: string;
  to: string;
  active: boolean;
}>;

/**
 * The title strip's sub-tabs (docs/ui.md §3). They always fit and never
 * scroll: on Obsidian mobile a sideways swipe opens a sidebar. On a phone
 * they share the strip's width; anywhere, a label that still has no room ends
 * in "…".
 */
export function SubTabs({ items }: { items: readonly SubTabItem[] }) {
  return (
    <nav
      aria-label={t('shell.tabs.label')}
      className="flex min-w-0 flex-1 items-stretch overflow-hidden"
    >
      {items.map((item) => (
        <Link
          key={item.key}
          to={item.to}
          aria-current={item.active ? 'page' : undefined}
          className={cn(
            'press flex min-w-0 items-center justify-center border-r px-2 whitespace-nowrap compact:flex-auto compact:px-1 wide:px-3',
            item.active
              ? 'bg-primary font-semibold text-on-primary hover:bg-primary'
              : 'text-text-muted hover:text-text',
          )}
        >
          <span className="truncate">{item.label}</span>
        </Link>
      ))}
    </nav>
  );
}
