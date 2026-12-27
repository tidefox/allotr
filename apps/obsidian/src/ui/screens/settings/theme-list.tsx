import {
  CUSTOM_THEME_LIMIT,
  THEME_SCHEMES,
  type CustomThemeView,
  type PaletteTheme,
  type ThemeScheme,
} from '@allotr/shared';
import { Button as AriaButton } from 'react-aria-components';
import { Button } from '@/components/buttons';
import { ButtonLink } from '@/components/button-link';
import { THEME_GROUPS } from '@/features/themes/families';
import {
  IconCheckLine,
  IconDeleteBinLine,
  IconDownload2Line,
  IconPencilLine,
} from '@/generated/icons';
import { cn } from '@/lib/utils';
import { t } from '@/messages/t';
import { SWATCH_ROLES } from './app-model.ts';
import { Swatches } from './app-parts.tsx';

// The theme picker (docs/ui.md §6): a light and a dark slot, so a family is a
// row with its light flavours on the left and its dark ones on the right.

const titleClass =
  'text-text-muted @min-[30rem]/list:w-28 @min-[30rem]/list:shrink-0';
const sidesClass = 'grid min-w-0 flex-1 grid-cols-2 gap-x-1';

function ThemeButton({
  theme,
  name,
  selected,
  onPick,
  className,
}: {
  theme: PaletteTheme;
  /** What to show; the accessible name is the theme's own and its scheme. */
  name: string;
  selected: boolean;
  onPick: () => void;
  className?: string;
}) {
  return (
    <AriaButton
      aria-pressed={selected}
      aria-label={`${theme.name} ${t(`themes.schemes.${theme.scheme}`)}`}
      onPress={onPick}
      className={cn(
        'flex h-row w-full min-w-0 items-center gap-2 px-1 text-left',
        selected
          ? 'bg-selection font-semibold'
          : 'hover:bg-card pressed:bg-card-raised',
        className,
      )}
    >
      <Swatches theme={theme} roles={SWATCH_ROLES} />
      <span className="min-w-0 flex-1 truncate font-ui">{name}</span>
      {selected ? (
        <IconCheckLine
          aria-hidden="true"
          className="size-4 shrink-0 text-primary"
        />
      ) : null}
    </AriaButton>
  );
}

export function ThemeList({
  inUse,
  scheme,
  custom,
  customPalettes,
  onPick,
  onDownload,
  onDelete,
}: {
  /** The theme of each slot. */
  inUse: ReadonlySet<string>;
  /** The scheme on screen. */
  scheme: ThemeScheme;
  custom: readonly CustomThemeView[];
  customPalettes: readonly PaletteTheme[];
  onPick: (theme: PaletteTheme) => void;
  onDownload: (theme: CustomThemeView, from: Element) => void;
  onDelete: (theme: CustomThemeView) => void;
}) {
  return (
    <div
      role="group"
      aria-label={t('settingsApp.palette.list')}
      className="@container/list"
    >
      {customPalettes.length === 0 ? null : (
        <section
          aria-label={t('settingsApp.palette.yours')}
          className="border-t-2 px-pad py-1"
        >
          <h3 className="text-text-muted">
            {t('settingsApp.palette.yours')}{' '}
            {t('settingsApp.palette.yoursCount', {
              count: customPalettes.length,
              limit: CUSTOM_THEME_LIMIT,
            })}
          </h3>
          {customPalettes.map((theme) => {
            const own = custom.find(({ id }) => id === theme.id);
            return own === undefined ? null : (
              <div key={theme.id} className="tight flex items-center gap-1">
                <ThemeButton
                  theme={theme}
                  name={`${theme.name} · ${t(`themes.schemes.${theme.scheme}`)}`}
                  selected={inUse.has(theme.id)}
                  onPick={() => {
                    onPick(theme);
                  }}
                  className="w-auto flex-1"
                />
                <ButtonLink
                  kind="bare"
                  to="/settings/themes/$id"
                  params={{ id: own.id }}
                  aria-label={t('settingsApp.themes.editLabel', {
                    name: own.name,
                  })}
                  className="px-0"
                >
                  <IconPencilLine className="size-4" />
                </ButtonLink>
                <Button
                  kind="bare"
                  icon={IconDownload2Line}
                  className="px-0"
                  aria-label={t('settingsApp.themes.downloadLabel', {
                    name: own.name,
                  })}
                  onPress={({ target }) => {
                    onDownload(own, target);
                  }}
                />
                <Button
                  kind="bare"
                  icon={IconDeleteBinLine}
                  className="px-0 text-negative"
                  aria-label={t('settingsApp.themes.deleteLabel', {
                    name: own.name,
                  })}
                  onPress={() => {
                    onDelete(own);
                  }}
                />
              </div>
            );
          })}
        </section>
      )}
      <div className="border-t-2 px-pad py-1">
        <div className="flex h-6">
          <span className={titleClass} />
          <SlotTitles scheme={scheme} />
        </div>
        {THEME_GROUPS.map((group) => (
          <section
            key={group.id}
            aria-label={group.name}
            className="py-0.5 @min-[30rem]/list:flex"
          >
            <h3
              className={cn(
                titleClass,
                'truncate @min-[30rem]/list:leading-(--h-row)',
              )}
            >
              {group.name}
            </h3>
            <div className={sidesClass}>
              {THEME_SCHEMES.map((side) => (
                <div key={side} className="min-w-0">
                  {group[side].map(({ theme, name }) => (
                    <ThemeButton
                      key={theme.id}
                      theme={theme}
                      name={name}
                      selected={inUse.has(theme.id)}
                      onPick={() => {
                        onPick(theme);
                      }}
                    />
                  ))}
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

/** `light` over one side and `dark` over the other, and which is on screen. */
function SlotTitles({ scheme }: { scheme: ThemeScheme }) {
  return (
    <div className={sidesClass}>
      {THEME_SCHEMES.map((side) => (
        <span key={side} className="flex items-center gap-2 px-1">
          {t(`themes.schemes.${side}`)}
          {side === scheme ? (
            <span className="flex items-center gap-1 text-text-muted">
              <span aria-hidden="true" className="size-2 bg-primary" />
              {t('settingsApp.palette.onScreen')}
            </span>
          ) : null}
        </span>
      ))}
    </div>
  );
}
