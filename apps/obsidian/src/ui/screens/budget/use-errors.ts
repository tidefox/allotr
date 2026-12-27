import { useState } from 'react';

export type FieldErrors<Field extends string> = Partial<Record<Field, string>>;

/**
 * What is wrong with each field of a sheet. `check` takes what a submit found
 * and says whether it may go on; `clear` drops a field's error once the field
 * changes.
 */
export function useErrors<Field extends string>() {
  const [errors, setErrors] = useState<FieldErrors<Field>>({});
  return {
    errors,
    check: (found: FieldErrors<Field>): boolean => {
      setErrors(found);
      return Object.keys(found).length === 0;
    },
    clear: (field: Field) => {
      setErrors((now) =>
        now[field] === undefined ? now : { ...now, [field]: undefined },
      );
    },
  };
}
