import type { ReactNode } from 'react';
import { Tile } from '@/components/layout';
import { Sheet } from '@/components/sheet';
import { t } from '@/messages/t';
import { cn } from '@/lib/utils';

// One budget, bill or person: a pane beside the list from 1000 px, a sheet
// over it below. Both hold the same figure, facts and lists
// (components/facts.tsx).

export function DetailPane({
  sheet,
  title,
  subtitle,
  actions,
  scroll,
  onClose,
  children,
}: {
  /** Below 1000 px there is no room beside the list. */
  sheet: boolean;
  title: string;
  subtitle?: string | undefined;
  /** In the pane's title bar; at the foot of a sheet, always in view. */
  actions?: ReactNode;
  /** The accessible name of the pane's scroll area. */
  scroll: string;
  onClose: () => void;
  children: ReactNode;
}) {
  if (!sheet)
    return (
      <Tile
        title={title}
        named
        subtitle={subtitle}
        actions={actions}
        scroll={scroll}
        className="flex-1"
      >
        {children}
      </Tile>
    );
  return (
    <Sheet
      isOpen
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={title}
      named
      closeLabel={t('budgetForms.close')}
    >
      <div className={cn('px-pad pt-2', actions === undefined && 'pb-4')}>
        {subtitle === undefined ? null : (
          <p className="text-text-muted">{subtitle}</p>
        )}
        {children}
        {actions === undefined ? null : (
          <div className="sticky bottom-0 -mx-pad mt-2 flex flex-wrap items-center justify-end gap-2 bg-canvas px-pad py-2">
            {actions}
          </div>
        )}
      </div>
    </Sheet>
  );
}

/**
 * A line across a list that names the rows under it, with their total. It is
 * `chrome`, as the half cubes between panes are.
 */
export function ListBreak({
  title,
  children,
  className,
}: {
  title: string;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'tight flex min-h-6 items-center justify-between gap-2 bg-raised px-pad text-text-muted',
        className,
      )}
    >
      <h3 className="min-w-0 truncate">{title}</h3>
      {children}
    </div>
  );
}
