import type { ReactNode } from 'react';
import { SectionTitle, Tile } from '@/components/layout';
import { Sheet } from '@/components/sheet';
import { t } from '@/messages/t';
import { cn } from '@/lib/utils';

// One budget, bill or person: a pane beside the list from 1000 px, a sheet
// over it below. Both hold the same figure, facts and lists.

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
  /** In the pane's title bar; the last row of a sheet. */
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
      closeLabel={t('budgetForms.close')}
    >
      <div className="px-pad pt-2 pb-4">
        {subtitle === undefined ? null : (
          <p className="text-text-muted">{subtitle}</p>
        )}
        {children}
        {actions === undefined ? null : (
          <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
            {actions}
          </div>
        )}
      </div>
    </Sheet>
  );
}

/** A well of `Fact`s across the pane, one line each. */
export function Facts({ children }: { children: ReactNode }) {
  return (
    <dl className="-mx-pad my-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 bg-chrome px-pad py-1">
      {children}
    </dl>
  );
}

/** A muted key and its value on the right; a long value wraps. */
export function Fact({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <>
      <dt className="text-text-muted">{label}</dt>
      <dd className="min-w-0 text-right font-ui wrap-anywhere">{children}</dd>
    </>
  );
}

/** The muted title of a list in the pane, with a control flush right. */
export function SectionHead({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="tight mt-2 flex min-h-6 items-center justify-between gap-2 [&>h3]:mt-0">
      <SectionTitle>{title}</SectionTitle>
      {children === undefined ? null : (
        <div className="-mr-2 flex shrink-0">{children}</div>
      )}
    </div>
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
        'tight flex min-h-6 items-center justify-between gap-2 bg-chrome px-pad text-text-muted',
        className,
      )}
    >
      <h3 className="min-w-0 truncate">{title}</h3>
      {children}
    </div>
  );
}
