import type { ReactNode } from 'react';

// The text field and choice menu moved to `@/components/form-fields`; they are
// re-exported here so existing imports keep working.
export { ChoiceField, TextField } from '@/components/form-fields';
export type { Choice } from '@/components/form-fields';

export function FormRow({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-2 items-end gap-2">{children}</div>;
}

/** The body of a sheet that is a form: its fields one under the other. */
export const formClass = 'flex flex-col gap-3 px-pad py-3';

/** A form's last line: a way out, then the main action flush right. */
export function FormActions({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-1 pt-1">
      {children}
    </div>
  );
}

/** One line of a list of name and amount in a form, and its remove button. */
export const lineClass =
  'flex items-start gap-1 [&>*]:shrink-0 [&>:first-child]:min-w-0 [&>:first-child]:flex-1 [&>:nth-child(2)]:w-[14ch]';
