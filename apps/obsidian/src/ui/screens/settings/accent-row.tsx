import {
  CANONICAL_HUES,
  slotColor,
  slotPaletteTheme,
  themeSetsAccent,
  type Accent,
  type Appearance,
  type PaletteTheme,
  type ThemeScheme,
} from '@allotr/shared';
import { useState } from 'react';
import {
  Input,
  RadioButton,
  RadioField,
  RadioGroup,
  Text,
  TextField as AriaTextField,
} from 'react-aria-components';
import { t } from '@/messages/t';
import { cn } from '@/lib/utils';
import { pickerValue } from '@/features/themes/draft.ts';
import { fieldClass } from '@/components/form-fields';

// The accent: which colour of the palette carries the interface (buttons,
// the active tab, the focus ring, the figure on the dashboard), or any hex.
// It is kept on this device. A palette that sets its own accent keeps it;
// the choice is then shown but does not apply (shared/theme/accent.ts).

const choice =
  'flex size-8 cursor-pointer items-center justify-center border-2 border-card bg-card hover:bg-card-raised selected:border-primary compact:size-10 data-disabled:cursor-not-allowed data-disabled:border-canvas data-disabled:bg-canvas data-disabled:text-text-muted';

const HEX = /^#(?:[0-9a-f]{3}){1,2}$/i;

function Option({
  value,
  label,
  wide = false,
  children,
}: {
  value: string;
  label: string;
  wide?: boolean;
  children: React.ReactNode;
}) {
  return (
    <RadioField value={value} aria-label={label} className="contents">
      <RadioButton className={cn(choice, wide && 'w-auto px-2 compact:w-auto')}>
        {children}
      </RadioButton>
    </RadioField>
  );
}

export function AccentRow({
  accent,
  onChange,
  appearance,
  customPalettes,
  scheme,
}: {
  accent: Accent;
  onChange: (accent: Accent) => void;
  appearance: Appearance;
  customPalettes: readonly PaletteTheme[];
  /** The scheme on screen, whose palette the swatches show. */
  scheme: ThemeScheme;
}) {
  const theme = slotPaletteTheme(appearance[scheme], scheme, customPalettes);
  const own = themeSetsAccent(theme);
  const custom = accent.startsWith('#');
  const [draft, setDraft] = useState(custom ? accent : '');
  const bad = draft !== '' && !HEX.test(draft);
  // The colours are still shown when the palette decides, as small cubes.
  const cube = own ? 'size-2' : 'size-4';
  return (
    <div className="px-pad py-1">
      <RadioGroup
        aria-label={t('settingsApp.palette.accent.label')}
        orientation="horizontal"
        isDisabled={own}
        value={custom ? 'custom' : accent}
        onChange={(next) => {
          if (next === 'custom') {
            if (HEX.test(draft)) onChange(draft);
          } else {
            onChange(next);
          }
        }}
      >
        <p>{t('settingsApp.palette.accent.label')}</p>
        <p className="font-ui text-text-muted">
          {own
            ? t('settingsApp.palette.accent.own')
            : t('settingsApp.palette.accent.hint')}
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-1">
          <Option
            value="auto"
            wide
            label={t('settingsApp.palette.accent.auto')}
          >
            {t('settingsApp.palette.accent.auto')}
          </Option>
          {CANONICAL_HUES.map((hue) => (
            <Option
              key={hue}
              value={hue}
              label={t('settingsApp.palette.accent.hue', {
                hue: t(`settingsApp.palette.accent.hues.${hue}`),
              })}
            >
              <span
                aria-hidden="true"
                className={cube}
                style={{
                  backgroundColor: slotColor(theme.palette, hue) ?? 'gray',
                }}
              />
            </Option>
          ))}
          <Option
            value="custom"
            wide
            label={t('settingsApp.palette.accent.custom')}
          >
            {HEX.test(draft) ? (
              <span
                aria-hidden="true"
                className={cn('mr-2', cube)}
                style={{ backgroundColor: pickerValue(draft) }}
              />
            ) : null}
            {t('settingsApp.palette.accent.custom')}
          </Option>
          <AriaTextField
            aria-label={t('settingsApp.palette.accent.hex')}
            value={draft}
            isDisabled={own}
            isInvalid={bad}
            onChange={(next) => {
              const value = next.trim();
              setDraft(value);
              if (HEX.test(value)) onChange(value);
            }}
            className="flex"
          >
            <Input
              spellCheck={false}
              autoComplete="off"
              autoCapitalize="off"
              maxLength={7}
              placeholder="#rrggbb"
              className={cn(fieldClass, 'w-24 disabled:cursor-not-allowed')}
            />
            {bad ? (
              <Text slot="errorMessage" className="sr-only">
                {t('themes.badHex')}
              </Text>
            ) : null}
          </AriaTextField>
          {bad ? (
            <span aria-hidden="true" className="px-1 text-negative">
              {t('themes.badHex')}
            </span>
          ) : null}
        </div>
      </RadioGroup>
    </div>
  );
}
