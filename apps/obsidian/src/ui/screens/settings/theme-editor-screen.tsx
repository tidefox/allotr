import { ButtonLink } from '@/components/button-link';
import {
  ACCENT_LIMIT,
  CANONICAL_HUES,
  DEFAULT_PALETTE_THEME_ID,
  NEUTRAL_SLOTS,
  PALETTE_THEMES,
  THEME_SCHEMES,
  type CustomThemeView,
  type PaletteTheme,
  type ThemeBodyV2,
} from '@allotr/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useEffect, useState, type SyntheticEvent } from 'react';
import {
  Input,
  TextField as AriaTextField,
  Text,
  type Selection,
} from 'react-aria-components';
import { Button, ToggleGroup } from '@/components/buttons';
import { Grid, Tile } from '@/components/layout';
import { MenuButton, MenuItem, MenuRadioItem } from '@/components/menu';
import { EmptyState } from '@/components/states';
import { useTheme } from '@/components/theme-provider';
import {
  checkDraft,
  draftFrom,
  pickerValue,
  withAccentName,
  withNewAccent,
  withoutAccent,
  type DraftCheck,
  type ThemeDraft,
} from '@/features/themes/draft';
import { clearDraft, peekDraft } from '@/features/themes/import-handoff';
import { failureText, ROLE_GROUPS } from '@/features/themes/labels';
import {
  IconAddLine,
  IconDeleteBinLine,
  IconPaletteLine,
} from '@/generated/icons';
import {
  appearanceQuery,
  createTheme,
  themesQuery,
  updateTheme,
} from '@/lib/appearance';
import { describeProblem } from '@/lib/problem';
import { sessionQuery } from '@/lib/session';
import { cn } from '@/lib/utils';
import { t } from '@/messages/t';
import {
  TextField,
  ChoiceField,
} from '@/screens/transactions/detail/fields.tsx';
import { fieldClass } from '@/components/form-fields';
import { Swatch, PreferenceRow } from './app-parts.tsx';
import {
  blockedReason,
  colorChoices,
  contrastVerdict,
} from './theme-editor-model.ts';
import { ThemePreview } from './theme-preview.tsx';
import { RoleGroupTile } from './theme-role-rows.tsx';

// The theme editor (ADR 0016, docs/ui.md §6) for /settings/themes/new and
// /settings/themes/$id: the palette (neutral ramp, named accents, which
// accent plays each hue), which palette colour each role takes and whether
// it may be adjusted for contrast, beside a live preview. The resolver fits
// every role it may; what it cannot fit is listed with where in the theme
// file it comes from, and blocks saving. Colours are typed as hex, with an
// in-app menu to take one from the palette.

function HexField({
  label,
  value,
  bad,
  choices,
  onChange,
}: {
  label: string;
  value: string;
  bad: boolean;
  choices: readonly { id: string; name: string; color: string }[];
  onChange: (value: string) => void;
}) {
  return (
    <div className="flex min-w-0 flex-col">
      <div className="flex items-center gap-1">
        <Swatch color={pickerValue(value)} />
        <AriaTextField
          aria-label={t('themeEditor.hexLabel', { name: label })}
          value={value}
          onChange={(next) => {
            onChange(next.trim());
          }}
          isInvalid={bad}
          className="flex"
        >
          <Input
            spellCheck={false}
            autoComplete="off"
            autoCapitalize="off"
            maxLength={7}
            className={cn(fieldClass, 'w-24')}
          />
          {bad ? (
            <Text slot="errorMessage" className="sr-only">
              {t('themes.badHex')}
            </Text>
          ) : null}
        </AriaTextField>
        <MenuButton
          iconOnly
          icon={IconPaletteLine}
          label={t('themeEditor.fromPalette', { name: label })}
          title={t('themeEditor.fromPaletteTitle')}
        >
          {choices.map((choice) => (
            <MenuItem
              key={choice.id}
              id={choice.id}
              label={t('themeEditor.colourChoice', {
                name: choice.name,
                color: choice.color,
              })}
              onAction={() => {
                onChange(choice.color);
              }}
            />
          ))}
        </MenuButton>
      </div>
      {bad ? (
        <p aria-hidden="true" className="text-negative">
          {t('themes.badHex')}
        </p>
      ) : null}
    </div>
  );
}

function NeutralsTile({
  draft,
  check,
  onChange,
}: {
  draft: ThemeDraft;
  check: DraftCheck;
  onChange: (next: ThemeDraft) => void;
}) {
  const choices = colorChoices(draft);
  return (
    <Tile
      title={t('themeEditor.neutrals.title')}
      subtitle={t('themeEditor.neutrals.subtitle')}
      bodyClassName="px-0 pb-0"
    >
      <p className="px-pad py-1 font-ui text-text-muted">
        {t('themes.neutralsHint')}
      </p>
      <div
        aria-hidden="true"
        data-testid="neutral-strip"
        className="mx-pad mb-1 flex h-4"
      >
        {NEUTRAL_SLOTS.map((slot) => (
          <span
            key={slot}
            className="flex-1"
            style={{ backgroundColor: pickerValue(draft.neutrals[slot]) }}
          />
        ))}
      </div>
      {NEUTRAL_SLOTS.map((slot) => (
        <PreferenceRow key={slot} label={slot}>
          <HexField
            label={slot}
            value={draft.neutrals[slot]}
            bad={check.badNeutrals.includes(slot)}
            choices={choices}
            onChange={(value) => {
              onChange({
                ...draft,
                neutrals: { ...draft.neutrals, [slot]: value },
              });
            }}
          />
        </PreferenceRow>
      ))}
    </Tile>
  );
}

function AccentsTile({
  draft,
  check,
  onChange,
}: {
  draft: ThemeDraft;
  check: DraftCheck;
  onChange: (next: ThemeDraft) => void;
}) {
  const choices = colorChoices(draft);
  const added = withNewAccent(draft);
  return (
    <Tile
      title={t('themeEditor.accents.title')}
      subtitle={t('themeEditor.accents.subtitle', { limit: ACCENT_LIMIT })}
      bodyClassName="px-0 pb-0"
      actions={
        added === undefined ? undefined : (
          <Button
            icon={IconAddLine}
            onPress={() => {
              onChange(added);
            }}
          >
            {t('themeEditor.addAccent')}
          </Button>
        )
      }
    >
      <p className="px-pad py-1 font-ui text-text-muted">
        {t('themes.accentsHint', { limit: ACCENT_LIMIT })}
      </p>
      {draft.accents.map((accent) => {
        const badName = check.badAccentNames.includes(accent.key);
        return (
          <div
            key={accent.key}
            className="flex flex-wrap items-start gap-x-2 gap-y-1 px-pad py-1"
          >
            <AriaTextField
              aria-label={t('themes.accentName')}
              value={accent.name}
              onChange={(next) => {
                onChange(
                  withAccentName(draft, accent.key, next.trim().toLowerCase()),
                );
              }}
              isInvalid={badName}
              className="flex min-w-28 flex-1 flex-col"
            >
              <Input
                spellCheck={false}
                autoComplete="off"
                autoCapitalize="off"
                maxLength={24}
                className={cn(fieldClass, 'min-w-28')}
              />
              {badName ? (
                <Text slot="errorMessage" className="text-negative">
                  {t('themes.badAccentName')}
                </Text>
              ) : null}
            </AriaTextField>
            <HexField
              label={accent.name}
              value={accent.color}
              bad={check.badAccentColors.includes(accent.key)}
              choices={choices}
              onChange={(color) => {
                onChange({
                  ...draft,
                  accents: draft.accents.map((a) =>
                    a.key === accent.key ? { ...a, color } : a,
                  ),
                });
              }}
            />
            <Button
              kind="bare"
              icon={IconDeleteBinLine}
              className="h-field px-1 text-negative"
              isDisabled={draft.accents.length <= 1}
              aria-label={t('themes.removeAccent', { name: accent.name })}
              onPress={() => {
                onChange(withoutAccent(draft, accent.key));
              }}
            />
          </div>
        );
      })}
    </Tile>
  );
}

function HuesTile({
  draft,
  onChange,
}: {
  draft: ThemeDraft;
  onChange: (next: ThemeDraft) => void;
}) {
  return (
    <Tile
      title={t('themeEditor.hues.title')}
      subtitle={t('themeEditor.hues.subtitle')}
      bodyClassName="px-0 pb-0"
    >
      <p className="px-pad py-1 font-ui text-text-muted">
        {t('themes.huesHint')}
      </p>
      {CANONICAL_HUES.map((hue) => (
        <MenuButton
          key={hue}
          variant="row"
          label={t(`themes.hueNames.${hue}`)}
          value={draft.hues[hue]}
          selectionMode="single"
          selectedKeys={new Set([draft.hues[hue]])}
          onSelectionChange={(keys: Selection) => {
            const [first] = keys === 'all' ? [] : [...keys];
            if (first !== undefined)
              onChange({
                ...draft,
                hues: { ...draft.hues, [hue]: String(first) },
              });
          }}
        >
          {draft.accents.map((accent) => (
            <MenuRadioItem
              key={accent.key}
              id={accent.name}
              label={accent.name}
            />
          ))}
        </MenuButton>
      ))}
    </Tile>
  );
}

function ContrastTile({ check }: { check: DraftCheck }) {
  const verdict = contrastVerdict(check);
  const summary =
    verdict.kind === 'invalid'
      ? t('themes.fixPalette')
      : verdict.kind === 'failing'
        ? t('themes.failing', { count: verdict.count })
        : verdict.kind === 'pass'
          ? t('themes.allPass')
          : `${t('themes.allPass')} ${t('themes.adjusted', { count: verdict.count })}`;
  const bad = verdict.kind === 'invalid' || verdict.kind === 'failing';
  return (
    <Tile title={t('themeEditor.contrast.title')}>
      {/* Only the summary is announced, not every role on every change. */}
      <p aria-live="polite" className="sr-only">
        {summary}
      </p>
      <p
        data-testid="contrast-summary"
        className={cn('flex gap-2 font-ui', bad && 'text-negative')}
      >
        <span aria-hidden="true" className={bad ? '' : 'text-positive'}>
          {bad ? '✗' : '✓'}
        </span>
        <span>{summary}</span>
      </p>
      {check.problems.length > 0 ? (
        <ul
          data-testid="contrast-failures"
          className="flex flex-col gap-1 pt-1"
        >
          {check.problems.map(({ path, failure }) => (
            <li
              key={`${path}-${failure.role}-${failure.reason === 'contrast' ? failure.surface : failure.slot}`}
            >
              <span className="block font-ui">{failureText(failure)}</span>
              <code className="block truncate text-text-muted">{path}</code>
            </li>
          ))}
        </ul>
      ) : null}
    </Tile>
  );
}

type Start = Pick<
  PaletteTheme,
  'id' | 'name' | 'scheme' | 'family' | 'palette' | 'roles'
>;

function ThemeEditor({
  userId,
  initial,
  editing,
  starts,
  startId,
}: {
  userId: string;
  initial: ThemeDraft;
  editing?: CustomThemeView | undefined;
  starts: readonly Start[];
  startId?: string | undefined;
}) {
  const [draft, setDraft] = useState(initial);
  const [start, setStart] = useState(startId ?? '');
  const [attempted, setAttempted] = useState(false);
  const check = checkDraft(draft);
  const { setSlot } = useTheme();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const save = useMutation({
    mutationFn: (body: ThemeBodyV2) =>
      editing === undefined ? createTheme(body) : updateTheme(editing.id, body),
    onSuccess: async () => {
      // A scheme change can move the theme out of its slot on the server.
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: themesQuery(userId).queryKey,
        }),
        queryClient.invalidateQueries({
          queryKey: appearanceQuery(userId).queryKey,
        }),
      ]);
    },
  });
  const problem = save.isError ? describeProblem(save.error) : null;

  function change(next: ThemeDraft) {
    setDraft(next);
    if (save.isError) save.reset();
  }

  // Saving is refused here, not by disabling the buttons, so the reason is
  // given where the person looks.
  function submit(use: boolean) {
    setAttempted(true);
    if (check.body === null) return;
    save.mutate(check.body, {
      onSuccess: (theme) => {
        if (use) setSlot(theme.scheme, theme.id);
        void navigate({ to: '/settings/$sub', params: { sub: 'app' } });
      },
    });
  }

  const reason = blockedReason(check);
  const blocked =
    !attempted || reason === null
      ? null
      : reason === 'name'
        ? t('themes.nameRequired')
        : reason === 'palette'
          ? t('themes.fixPalette')
          : t('themes.fixFirst');
  const message = blocked ?? problem?.message;
  const busy = save.isPending;

  return (
    <form
      noValidate
      aria-label={
        editing === undefined ? t('themes.newTitle') : t('themes.editTitle')
      }
      onSubmit={(event: SyntheticEvent) => {
        event.preventDefault();
        submit(false);
      }}
    >
      {/* The preview and the contrast stay in view beside the long list. */}
      <div className="grid grid-cols-1 gap-1 wide:grid-cols-[minmax(0,1fr)_calc(var(--u)*48)] wide:grid-rows-[auto_1fr]">
        <Tile
          title={
            editing === undefined ? t('themes.newTitle') : t('themes.editTitle')
          }
          primary
          bodyClassName="flex flex-col gap-2"
        >
          <p className="font-ui text-text-muted">{t('themes.intro')}</p>
          <TextField
            label={t('themes.name')}
            value={draft.name}
            error={
              attempted && check.nameError
                ? t('themes.nameRequired')
                : undefined
            }
            onChange={(name) => {
              change({ ...draft, name });
            }}
          />
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 [&>*]:min-w-0">
            {editing === undefined && starts.length > 0 ? (
              <ChoiceField
                label={t('themes.startFrom')}
                value={start}
                placeholder={t('themes.startFrom')}
                choices={starts.map((theme) => ({
                  id: theme.id,
                  label: `${theme.name} (${t(`themes.schemes.${theme.scheme}`)})`,
                }))}
                onChange={(id) => {
                  const theme = starts.find((s) => s.id === id);
                  setStart(id);
                  if (theme !== undefined) change(draftFrom(theme, draft.name));
                }}
              />
            ) : null}
            <div className="flex items-center gap-2">
              <span className="text-text-muted">{t('themes.scheme')}</span>
              <ToggleGroup
                label={t('themes.scheme')}
                options={THEME_SCHEMES.map((id) => ({
                  id,
                  label: t(`themes.schemes.${id}`),
                }))}
                value={draft.scheme}
                onChange={(scheme) => {
                  change({ ...draft, scheme });
                }}
              />
            </div>
          </div>
        </Tile>
        <div className="flex flex-col bg-canvas wide:col-start-2 wide:row-span-2 wide:row-start-1">
          <div className="flex flex-col gap-1 bg-chrome wide:sticky wide:top-0">
            <Tile title={t('themeEditor.preview.title')}>
              {check.resolved === null ? (
                <p className="font-ui text-text-muted">
                  {t('themes.fixPalette')}
                </p>
              ) : (
                <ThemePreview
                  roles={check.resolved.roles}
                  testId="theme-preview"
                />
              )}
            </Tile>
            <ContrastTile check={check} />
          </div>
        </div>
        <div className="@container/editor min-w-0">
          <div className="grid grid-cols-1 gap-1 @min-[44rem]/editor:grid-cols-2">
            <NeutralsTile draft={draft} check={check} onChange={change} />
            <AccentsTile draft={draft} check={check} onChange={change} />
            <HuesTile draft={draft} onChange={change} />
            {ROLE_GROUPS.map(([group, roles]) => (
              <RoleGroupTile
                key={group}
                group={group}
                roles={roles}
                draft={draft}
                resolved={check.resolved}
                onChange={change}
              />
            ))}
          </div>
        </div>
      </div>
      <div className="sticky bottom-0 z-[1] mt-1 border-t-4 bg-canvas px-pad py-2">
        {message === undefined ? null : (
          <p role="alert" className="pb-1 text-negative">
            {message}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button kind="primary" type="submit" isDisabled={busy}>
            {busy ? t('themeEditor.saving') : t('themeEditor.save')}
          </Button>
          <Button
            isDisabled={busy}
            onPress={() => {
              submit(true);
            }}
          >
            {t('themeEditor.saveAndUse')}
          </Button>
          <ButtonLink to="/settings/$sub" params={{ sub: 'app' }}>
            {t('themeEditor.cancel')}
          </ButtonLink>
        </div>
      </div>
    </form>
  );
}

function Notice({ children }: { children: string }) {
  return (
    <Grid className="min-h-full content-start">
      <Tile title={t('themes.editTitle')} span="full">
        <p role="status" className="py-2 text-text-muted">
          {children}
        </p>
      </Tile>
    </Grid>
  );
}

// A new theme starts from an imported palette, a shipped or custom theme
// (`?from=` is not routed yet), or by default the one in use for the light slot.
function NewTheme({ userId }: { userId: string }) {
  const { customPalettes, customThemes, appearance } = useTheme();
  const [imported] = useState(peekDraft);
  useEffect(clearDraft, []);
  if (customThemes === undefined)
    return <Notice>{t('themeEditor.loading')}</Notice>;
  const starts = [...PALETTE_THEMES, ...customPalettes];
  const start =
    starts.find((theme) => theme.id === appearance.light) ??
    starts.find((theme) => theme.id === DEFAULT_PALETTE_THEME_ID.light);
  if (start === undefined) return <Notice>{t('themeEditor.notFound')}</Notice>;
  return (
    <ThemeEditor
      userId={userId}
      initial={imported ?? draftFrom(start)}
      starts={starts}
      startId={imported === undefined ? start.id : undefined}
    />
  );
}

function EditTheme({ userId, id }: { userId: string; id: string }) {
  const { customThemes } = useTheme();
  if (customThemes === undefined)
    return <Notice>{t('themeEditor.loading')}</Notice>;
  const theme = customThemes.find((custom) => custom.id === id);
  if (theme === undefined)
    return (
      <Grid className="min-h-full content-start">
        <Tile title={t('themes.editTitle')} span="full">
          <EmptyState
            title={t('themeEditor.notFound')}
            hint={t('themes.notFound')}
            action={
              <ButtonLink to="/settings/$sub" params={{ sub: 'app' }}>
                {t('themeEditor.back')}
              </ButtonLink>
            }
          />
        </Tile>
      </Grid>
    );
  return (
    <ThemeEditor
      key={theme.id}
      userId={userId}
      initial={draftFrom(theme, theme.name)}
      editing={theme}
      starts={[]}
    />
  );
}

/** `/settings/themes/new` (no id) and `/settings/themes/$id`. */
export function ThemeEditorScreen({ id }: { id?: string }) {
  const session = useQuery(sessionQuery).data;
  if (session === undefined) return <Notice>{t('themeEditor.loading')}</Notice>;
  return id === undefined ? (
    <NewTheme userId={session.user.id} />
  ) : (
    <EditTheme userId={session.user.id} id={id} />
  );
}
