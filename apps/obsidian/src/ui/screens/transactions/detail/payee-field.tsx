import { useQuery } from '@tanstack/react-query';
import { Button } from 'react-aria-components';
import { TextField } from '@/components/form-fields';
import { payeeSuggestions } from '@/features/payees/model';
import { payeesQuery } from '@/lib/ledger';
import { t } from '@/messages/t';

const SHOWN = 6;

/**
 * The optional payee of an expense or income entry: typed, or picked from
 * the payees under it. A name not used before makes a new payee.
 */
export function PayeeField({
  kind,
  value,
  onChange,
  error,
}: {
  kind: 'expense' | 'income';
  value: string;
  onChange: (name: string) => void;
  error?: string | undefined;
}) {
  const payees = useQuery(payeesQuery).data?.payees ?? [];
  const offered = payeeSuggestions(payees, value, SHOWN);
  return (
    <div data-log-part="payee" className="flex flex-col gap-1">
      <TextField
        label={t('payeeField.label')}
        value={value}
        onChange={onChange}
        error={error}
        placeholder={t(`payeeField.hint.${kind}`)}
      />
      {offered.length === 0 ? null : (
        <div
          role="group"
          aria-label={t('payeeField.suggestions')}
          className="flex flex-wrap gap-1"
        >
          {offered.map((payee) => (
            <Button
              key={payee.id}
              type="button"
              onPress={() => {
                onChange(payee.name);
              }}
              className="flex h-hit max-w-full min-w-hit items-center bg-card px-2 hover:bg-card-raised"
            >
              <span className="truncate">{payee.name}</span>
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
