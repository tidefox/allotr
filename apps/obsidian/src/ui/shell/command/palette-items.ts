import { DEVICE_PREFS, type MotionPref } from '@/lib/device-prefs';
import { formatSigned } from '@/lib/format-money';
import { t } from '@/messages/t';
import { navItems, settingsItem, subTabs } from '../../nav-items.ts';
import { subTabPath } from '../title-strip.tsx';
import type { LoggedEntry, NewFormKind } from './store.ts';

// What the command palette offers (docs/ui.md §3): everything that can be
// created, every destination and sub-tab, and the switches used most.

export type PaletteGroup = 'do' | 'go' | 'view' | 'find';

export type PaletteAction =
  | { readonly type: 'new'; readonly kind: NewFormKind }
  | { readonly type: 'undo' }
  | { readonly type: 'go'; readonly to: string }
  | {
      readonly type: 'toggle';
      readonly what: 'hints' | 'shortcuts';
    }
  | { readonly type: 'motion'; readonly to: MotionPref };

export interface PaletteItem {
  readonly id: string;
  readonly group: PaletteGroup;
  readonly label: string;
  /** More words that find it. */
  readonly words: string;
  /** The key that does the same. */
  readonly hint?: string;
  /** Listed only before anything is typed, or only after. */
  readonly when?: 'idle' | 'typed';
  readonly action: PaletteAction;
}

const created = [
  ['expense', 'n'],
  ['income', undefined],
  ['transfer', undefined],
  ['split', undefined],
  ['bill', undefined],
  ['iou', undefined],
  ['payday', undefined],
] as const;

export function paletteItems(state: {
  readonly lastLogged: LoggedEntry | null;
  readonly hints: boolean;
  readonly motion: boolean;
  readonly shortcuts: boolean;
}): PaletteItem[] {
  const makes: PaletteItem[] = created.map(([kind, hint]) => ({
    id: `new-${kind}`,
    group: 'do',
    label: t(`shell.palette.do.${kind}`),
    words: t(`shell.palette.words.${kind}`),
    ...(hint === undefined ? {} : { hint }),
    action: { type: 'new', kind },
  }));
  const { lastLogged } = state;
  if (lastLogged !== null)
    makes.push({
      id: 'undo',
      group: 'do',
      label: t('shell.palette.do.undo', {
        entry: [
          lastLogged.kind === 'transfer'
            ? formatSigned(lastLogged.amount, 'symbol', 'en').replace('+', '')
            : formatSigned(lastLogged.amount, 'symbol', 'en'),
          lastLogged.categoryLabel ?? lastLogged.accountName,
        ].join(' '),
      }),
      words: '',
      action: { type: 'undo' },
    });

  const go: PaletteItem[] = [];
  for (const [index, item] of [...navItems, settingsItem].entries()) {
    const screen = t(item.label).toLowerCase();
    go.push({
      id: `go-${item.key}`,
      group: 'go',
      label: screen,
      words: t(item.short),
      hint: item.key === 'settings' ? ',' : String(index + 1),
      action: { type: 'go', to: item.to },
    });
    if (!(item.key in subTabs)) continue;
    const key = item.key as keyof typeof subTabs;
    for (const tab of subTabs[key]) {
      const to = subTabPath(key, tab);
      // The first sub-tab of Accounts is the screen itself.
      if (to === item.to) continue;
      go.push({
        id: `go-${to}`,
        group: 'go',
        label: t('shell.palette.sub', {
          screen,
          tab: t(`shell.tabs.${tab}`),
        }),
        words: '',
        action: { type: 'go', to },
      });
    }
  }

  const toggle = (what: 'hints' | 'shortcuts'): PaletteItem => ({
    id: `view-${what}`,
    group: 'view',
    label: t(`shell.palette.${what}.${state[what] ? 'off' : 'on'}`),
    words: '',
    action: { type: 'toggle', what },
  });
  const views: PaletteItem[] = [
    toggle('hints'),
    // One switch in the list; `motion off` and the others once typed.
    {
      id: 'view-motion',
      group: 'view',
      label: t(`shell.palette.motion.${state.motion ? 'off' : 'on'}`),
      words: '',
      when: 'idle',
      action: { type: 'motion', to: state.motion ? 'off' : 'full' },
    },
    ...DEVICE_PREFS.motion.schema.options.map((to): PaletteItem => ({
      id: `motion-${to}`,
      group: 'view',
      label: t('shell.palette.motion.set', {
        mode: t(`settingsApp.interface.motions.${to}`),
      }),
      words: t('shell.palette.motion.words'),
      when: 'typed',
      action: { type: 'motion', to },
    })),
    toggle('shortcuts'),
  ];
  return [...makes, ...go, ...views];
}

/**
 * The items that match every word typed, best first within their groups: a
 * word at the start of the label, then in it, then in the extra words.
 */
export function filterItems(
  items: readonly PaletteItem[],
  query: string,
): PaletteItem[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return items.filter((i) => i.when !== 'typed');
  const rank = (item: PaletteItem): number | null => {
    let worst = 0;
    for (const word of words) {
      const label = item.label.toLowerCase();
      const at = label.startsWith(word)
        ? 0
        : new RegExp(`(^|[^\\p{L}\\p{N}])${escape(word)}`, 'u').test(label)
          ? 1
          : label.includes(word)
            ? 2
            : item.words.toLowerCase().includes(word)
              ? 3
              : null;
      if (at === null) return null;
      worst = Math.max(worst, at);
    }
    return worst;
  };
  const groups: PaletteGroup[] = ['do', 'go', 'view'];
  return items
    .filter((item) => item.when !== 'idle')
    .map((item, index) => ({ item, index, rank: rank(item) }))
    .filter((x): x is typeof x & { rank: number } => x.rank !== null)
    .sort(
      (a, b) =>
        groups.indexOf(a.item.group) - groups.indexOf(b.item.group) ||
        a.rank - b.rank ||
        a.index - b.index,
    )
    .map(({ item }) => item);
}

function escape(word: string): string {
  return word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
