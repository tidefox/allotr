import { Link, type LinkProps } from '@tanstack/react-router';
import { use, type ComponentProps, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { ButtonKindContext, type ButtonKind } from './button-kind.ts';
import { buttonClass } from './buttons.tsx';

/** A link with the face of a `Button`: it goes somewhere instead of acting. */
export function ButtonLink({
  kind,
  className,
  children,
  ...props
}: LinkProps &
  Omit<ComponentProps<'a'>, keyof LinkProps | 'className' | 'children'> & {
    /** `plain`, or `bare` in a title bar. */
    kind?: ButtonKind;
    className?: string;
    children: ReactNode;
  }) {
  const inherited = use(ButtonKindContext);
  return (
    <Link {...props} className={cn(buttonClass(kind ?? inherited), className)}>
      {children}
    </Link>
  );
}
