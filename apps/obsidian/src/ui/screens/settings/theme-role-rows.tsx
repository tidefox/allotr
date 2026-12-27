import {
  CONTRAST_MINIMUM,
  formatContrastRatio,
  ROLE_SPECS,
  type ResolvedTheme,
  type Role,
} from '@allotr/shared';
import { useState } from 'react';
import type { Selection } from 'react-aria-components';
import { Button } from '@/components/buttons';
import { Tile } from '@/components/layout';
import { MenuButton, MenuRadioItem } from '@/components/menu';
import {
  NOTICEABLE_DELTA_L,
  roleEntry,
  withRole,
  type ThemeDraft,
} from '@/features/themes/draft';
import { roleLabel, type ROLE_GROUPS } from '@/features/themes/labels';
import {
  IconArrowDownSLine,
  IconArrowRightSLine,
  IconRefreshLine,
} from '@/generated/icons';
import { t } from '@/messages/t';
import { CheckControl, Swatch } from './app-parts.tsx';
import {
  contrastSummary,
  isContentRole,
  roleRatios,
  roleSlotChoices,
  slotChoices,
  type RoleRatio,
} from './theme-editor-model.ts';

// The theme editor's roles: which palette colour each one takes, and under it
// the contrast it reaches and whether it may be adjusted to get there.

/** "✓ 5.27:1 on Card", and what it needs when it fails. */
function Ratio({ role, of }: { role: Role; of: RoleRatio }) {
  const { surface, ratio, pass } = of;
  const kind = ROLE_SPECS[role].kind;
  return (
    <span className={pass ? 'text-text-muted' : 'text-negative'}>
      <span aria-hidden="true" className={pass ? 'text-positive' : ''}>
        {pass ? '✓ ' : '✗ '}
      </span>
      {t('themes.ratioOn', {
        ratio: formatContrastRatio(ratio),
        surface: roleLabel(surface),
      })}
      {pass || kind === 'surface' || kind === 'decorative'
        ? null
        : t('themeEditor.needs', { ratio: CONTRAST_MINIMUM[kind] })}
      <span className="sr-only">
        {' '}
        {pass ? t('themes.ratioPass') : t('themes.ratioFail')}
      </span>
    </span>
  );
}

/** The ratios that matter: every failure, or else the lowest; the rest folds. */
function Ratios({ role, ratios }: { role: Role; ratios: RoleRatio[] }) {
  const [open, setOpen] = useState(false);
  const { shown, rest } = contrastSummary(ratios);
  const Arrow = open ? IconArrowDownSLine : IconArrowRightSLine;
  return (
    <div className="min-w-0 flex-1">
      <div className="flex flex-wrap items-center gap-x-2">
        <ul>
          {shown.map((of) => (
            <li key={of.surface}>
              <Ratio role={role} of={of} />
            </li>
          ))}
        </ul>
        {rest.length === 0 ? null : (
          <Button
            kind="bare"
            className="gap-0 px-0 text-text-muted hover:text-text"
            aria-expanded={open}
            aria-label={t('themeEditor.moreRatios', {
              role: roleLabel(role),
              count: rest.length,
            })}
            onPress={() => {
              setOpen(!open);
            }}
          >
            +{rest.length}
            <Arrow className="size-4" />
          </Button>
        )}
      </div>
      {open ? (
        <ul>
          {rest.map((of) => (
            <li key={of.surface}>
              <Ratio role={role} of={of} />
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function RoleRow({
  role,
  draft,
  resolved,
  slots,
  onChange,
}: {
  role: Role;
  draft: ThemeDraft;
  resolved: ResolvedTheme;
  slots: readonly string[];
  onChange: (next: ThemeDraft) => void;
}) {
  const entry = roleEntry(draft, role);
  const fit = resolved.fitted[role];
  const label = roleLabel(role);
  const ratios = roleRatios(role, resolved);
  return (
    <li data-role={role} aria-label={label} className="px-pad py-1">
      <div className="flex min-h-row items-center gap-2">
        <span
          data-testid={fit === undefined ? undefined : 'split-swatch'}
          className="flex shrink-0"
        >
          {fit === undefined ? null : <Swatch color={fit.from} />}
          <Swatch color={resolved.roles[role]} />
        </span>
        <span className="min-w-0 flex-1">{label}</span>
        <MenuButton
          label={t('themeEditor.slotFrom')}
          value={entry.slot}
          title={t('themes.slot', { role: label })}
          selectionMode="single"
          selectedKeys={new Set([entry.slot])}
          onSelectionChange={(keys: Selection) => {
            const [first] = keys === 'all' ? [] : [...keys];
            if (first !== undefined)
              onChange(
                withRole(draft, role, { ...entry, slot: String(first) }),
              );
          }}
        >
          {roleSlotChoices(slots, entry.slot).map((slot) => (
            <MenuRadioItem key={slot} id={slot} label={slot} />
          ))}
        </MenuButton>
        {/* The place of the reset stays, so the menus line up. */}
        <span className="flex w-hit shrink-0 justify-center">
          {draft.roles[role] === undefined ? null : (
            <Button
              kind="bare"
              icon={IconRefreshLine}
              className="px-0 text-text-muted hover:text-text"
              aria-label={t('themes.reset', { role: label })}
              onPress={() => {
                onChange(withRole(draft, role, undefined));
              }}
            />
          )}
        </span>
      </div>
      {isContentRole(role) ? (
        <div className="flex items-start gap-2 pl-6">
          <Ratios role={role} ratios={ratios} />
          <CheckControl
            label={t('themes.fit', { role: label })}
            text={t('themeEditor.fit')}
            checked={entry.fit !== 'off'}
            onChange={(on) => {
              onChange(
                withRole(draft, role, { ...entry, fit: on ? 'auto' : 'off' }),
              );
            }}
          />
        </div>
      ) : null}
      {fit === undefined ? null : (
        <p className="pl-6 font-ui text-text-muted">
          {t('themes.fitted', {
            from: fit.from,
            to: fit.to,
            delta: fit.deltaL.toPrecision(2),
          })}
          {fit.deltaL >= NOTICEABLE_DELTA_L ? (
            <span className="block text-text">{t('themes.noticeable')}</span>
          ) : null}
        </p>
      )}
    </li>
  );
}

export function RoleGroupTile({
  group,
  roles,
  draft,
  resolved,
  onChange,
}: {
  group: (typeof ROLE_GROUPS)[number][0];
  roles: readonly Role[];
  draft: ThemeDraft;
  resolved: ResolvedTheme | null;
  onChange: (next: ThemeDraft) => void;
}) {
  const slots = slotChoices(draft);
  return (
    <Tile
      title={t(`themes.groups.${group}`)}
      subtitle={t('themes.tabs.roles')}
      bodyClassName="px-0"
    >
      {resolved === null ? (
        <p className="px-pad py-1 text-text-muted">{t('themes.fixPalette')}</p>
      ) : (
        <ul>
          {roles.map((role) => (
            <RoleRow
              key={role}
              role={role}
              draft={draft}
              resolved={resolved}
              slots={slots}
              onChange={onChange}
            />
          ))}
        </ul>
      )}
    </Tile>
  );
}
