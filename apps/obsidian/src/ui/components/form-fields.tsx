import {
  Input,
  Label,
  Text,
  TextField as AriaTextField,
  type Selection,
} from 'react-aria-components';
import { MenuButton, MenuRadioItem } from '@/components/menu';
import { cn } from '@/lib/utils';

// The two controls the detail sheets share: a text field with its label and
// error, and a choice that opens an in-app menu (never a native select).

/** The well of a one-line input, also for one with its own layout. */
export const fieldClass =
  'field h-field w-full min-w-0 px-2 text-text placeholder:text-text-muted';

export function TextField({
  label,
  value,
  onChange,
  error,
  placeholder,
  inputMode,
  autoFocus,
  labelHidden = false,
  inputClassName,
}: {
  label: string;
  /** Leaves the label to assistive technology, where a heading says it. */
  labelHidden?: boolean;
  inputClassName?: string;
  value: string;
  onChange: (value: string) => void;
  error?: string | undefined;
  placeholder?: string | undefined;
  inputMode?: 'text' | 'decimal' | 'numeric' | undefined;
  autoFocus?: boolean | undefined;
}) {
  return (
    <AriaTextField
      value={value}
      onChange={onChange}
      isInvalid={error !== undefined}
      {...(autoFocus === true ? { autoFocus: true } : {})}
      className="flex min-w-0 flex-col"
    >
      <Label className={cn('text-text-muted', labelHidden && 'sr-only')}>
        {label}
      </Label>
      <Input
        {...(placeholder === undefined ? {} : { placeholder })}
        {...(inputMode === undefined ? {} : { inputMode })}
        className={cn(fieldClass, inputClassName)}
      />
      {error === undefined ? null : (
        <Text slot="errorMessage" className="text-negative">
          {error}
        </Text>
      )}
    </AriaTextField>
  );
}

export type Choice = Readonly<{ id: string; label: string }>;

/** A labelled `label · value ▾` menu over a short list. */
export function ChoiceField({
  label,
  value,
  choices,
  placeholder,
  onChange,
  error,
  labelHidden = false,
}: {
  label: string;
  /** Leaves the label to assistive technology, where a heading says it. */
  labelHidden?: boolean;
  value: string;
  choices: readonly Choice[];
  placeholder: string;
  onChange: (id: string) => void;
  error?: string | undefined;
}) {
  const chosen = choices.find((c) => c.id === value);
  return (
    <div className="flex flex-col gap-1">
      <MenuButton
        label={label}
        labelHidden={labelHidden}
        value={chosen?.label ?? placeholder}
        selectionMode="single"
        selectedKeys={new Set(value === '' ? [] : [value])}
        onSelectionChange={(keys: Selection) => {
          const [first] = keys === 'all' ? [] : [...keys];
          if (first !== undefined) onChange(String(first));
        }}
        className="h-field w-full"
      >
        {choices.map((choice) => (
          <MenuRadioItem
            key={choice.id}
            id={choice.id}
            label={choice.label}
            named
          />
        ))}
      </MenuButton>
      {error === undefined ? null : (
        <p role="alert" className="text-negative">
          {error}
        </p>
      )}
    </div>
  );
}
