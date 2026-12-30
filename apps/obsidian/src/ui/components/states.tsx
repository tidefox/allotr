import type { CategoryIcon as CategoryIconKey } from '@allotr/shared';
import type { ComponentType, ReactNode } from 'react';
import {
  categoryIconComponents,
  IconCheckLine,
  type IconProps,
} from '@/generated/icons';
import { cn } from '@/lib/utils';
import { Button } from './buttons.tsx';
import { useAutoDismiss } from './use-auto-dismiss.ts';

const seriesText = {
  1: 'text-series-1',
  2: 'text-series-2',
  3: 'text-series-3',
  4: 'text-series-4',
  5: 'text-series-5',
  6: 'text-series-6',
  7: 'text-series-7',
  8: 'text-series-8',
} as const;

/** A Remix glyph for a stored category key, in its series colour. */
export function CategoryIcon({
  name,
  color,
  className,
}: {
  name: CategoryIconKey;
  color?: keyof typeof seriesText;
  className?: string;
}) {
  const Icon = categoryIconComponents[name];
  return (
    <Icon
      className={cn(
        'size-4 shrink-0',
        color === undefined ? 'text-text-muted' : seriesText[color],
        className,
      )}
    />
  );
}

/** What will appear here and how to add the first one, in a blank tile. */
export function EmptyState({
  icon: Icon,
  title,
  hint,
  action,
}: {
  icon?: ComponentType<IconProps>;
  title: string;
  hint: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-start px-pad">
      {Icon === undefined ? null : <Icon className="mb-2 text-text-muted" />}
      <p>{title}</p>
      <p className="font-ui text-text-muted">{hint}</p>
      {action === undefined ? null : <div className="mt-2">{action}</div>}
    </div>
  );
}

/**
 * One line of the reply strip above the command line: what was just logged,
 * or an answer to a typed line. It lies over the content on `card`, and goes
 * by itself.
 */
export function ReplyLine({
  onDismiss,
  dismissAfterMs = 5000,
  wraps = false,
  children,
}: {
  /** A question too long to share a phone's line with its answers. */
  wraps?: boolean;
  onDismiss: () => void;
  /** Null for one that waits until it is dealt with. */
  dismissAfterMs?: number | null;
  children: ReactNode;
}) {
  useAutoDismiss(dismissAfterMs, onDismiss);
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'enter-pop flex min-h-bar items-center gap-3 bg-card px-pad compact:min-h-10 compact:gap-2',
        wraps && 'compact:flex-wrap compact:justify-end',
      )}
    >
      {children}
    </div>
  );
}

/** After logging: ✓, category icon, amount, account, "left today", undo. */
export function ResultLine({
  icon,
  amount,
  account,
  left,
  undoLabel,
  onUndo,
  onDismiss,
}: {
  icon: ReactNode;
  amount: ReactNode;
  account: string;
  left: ReactNode;
  undoLabel: string;
  onUndo: () => void;
  onDismiss: () => void;
}) {
  return (
    <ReplyLine onDismiss={onDismiss}>
      <IconCheckLine className="size-4 shrink-0 text-positive" />
      {icon}
      <span className="shrink-0">{amount}</span>
      <span className="min-w-0 flex-1 truncate font-ui text-text-muted">
        {account}
      </span>
      {/* Without room for it, it wraps out of the line and is dropped whole. */}
      <span className="flex h-6 min-w-0 flex-wrap justify-end overflow-hidden">
        <span className="h-6 w-0" />
        <span className="leading-6 whitespace-nowrap">{left}</span>
      </span>
      <Button kind="bare" className="shrink-0 hover:bg-canvas" onPress={onUndo}>
        {undoLabel}
      </Button>
    </ReplyLine>
  );
}
