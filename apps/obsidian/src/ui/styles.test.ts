import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  contrastRatio,
  DEFAULT_PALETTE_THEME_ID,
  findPaletteTheme,
  PALETTE_THEMES,
  ROLES,
} from '@allotr/shared';
import { describe, expect, it } from 'vitest';
import { tokensCss } from '../../scripts/generate-tokens.ts';

// The stylesheet's colours come from the resolver in @allotr/shared, through
// generated/tokens.css; these fail when the pieces drift apart.

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), 'utf8');
const css = read('./styles.css');
const generated = read('./generated/tokens.css');

function block(source: string, selector: string): Record<string, string> {
  const start = source.indexOf(`\n${selector} {`);
  expect(start, `${selector} block`).toBeGreaterThanOrEqual(0);
  const body = source.slice(start, source.indexOf('}', start));
  return Object.fromEntries(
    [...body.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)].map(([, name, value]) => [
      name ?? '',
      value?.trim() ?? '',
    ]),
  );
}

describe('generated/tokens.css', () => {
  it('is what the generator writes', () => {
    expect(generated).toBe(tokensCss());
  });

  it.each([
    [':root', 'light'],
    [":root[data-theme='dark']", 'dark'],
  ] as const)('%s holds the default %s theme', (selector, scheme) => {
    const theme = findPaletteTheme(DEFAULT_PALETTE_THEME_ID[scheme], []);
    const declared = block(generated, selector);
    for (const role of ROLES) {
      expect(declared[role], role).toBe(theme?.resolved.roles[role]);
    }
  });
});

describe('styles.css', () => {
  it('points the dark variant at data-theme, not the device setting', () => {
    expect(css).toContain(
      '@custom-variant dark (&:where([data-theme=dark], [data-theme=dark] *));',
    );
    expect(css).not.toContain('prefers-color-scheme');
    expect(generated).not.toContain('prefers-color-scheme');
  });

  it('makes every role a colour utility', () => {
    for (const role of ROLES) {
      expect(css).toContain(`--color-${role}: var(--${role});`);
    }
  });

  it('has no colour names from before the roles', () => {
    for (const name of [
      'background',
      'foreground',
      'muted',
      'muted-foreground',
      'plot',
      'today',
      'over',
      'border',
      'input',
      'destructive',
      'primary-foreground',
    ])
      expect(css).not.toContain(`--color-${name}:`);
  });

  it('never uses a box shadow for depth', () => {
    expect(css).not.toMatch(/box-shadow/);
  });

  it('keeps the root at 100 % and sizes in rem', () => {
    expect(css).toMatch(/html\s*{[^}]*font-size:\s*100%/);
  });

  it('has no radius anywhere', () => {
    expect(css).toContain('--radius-*: initial;');
    expect(css).not.toMatch(/border-radius/);
  });

  it('keeps surfaces opaque', () => {
    // Opacity is only for a dragged item, never in the base stylesheet. Full
    // opacity undoes the one React Aria hides a modal with. The palette alone
    // fades, for the 100 ms it takes to open or close.
    const still = css
      .replace('opacity: 1 !important;', '')
      .replace(/@keyframes snap-(in|out) \{[^}]*\}/g, '');
    expect(still).not.toMatch(/(?<!-)opacity\s*:/);
    // The scrollbar is the one see-through thing (ADR 0041).
    const rest = css.replaceAll(/var\(--scroll-\w+\),\s*transparent/g, '');
    expect(rest).not.toMatch(/rgba?\(|hsla?\(|transparent/);
  });

  it('puts container thresholds in px, not rem', () => {
    const queries = [...css.matchAll(/@container frame \(([^)]*)\)/g)];
    expect(queries.length).toBeGreaterThan(0);
    for (const [, condition] of queries)
      expect(condition).not.toMatch(/rem|em/);
  });

  it('sets figures in JetBrains Mono and names in Plex Sans Thai', () => {
    expect(css).toMatch(
      /--font-num:\s*'Allotr Symbols',\s*'Allotr JetBrains Mono'/,
    );
    expect(css).toMatch(
      /--font-ui:\s*'Allotr Symbols',\s*'Allotr Plex Sans Thai'/,
    );
    // font-sans is content text: names, notes and hints.
    expect(css).toContain('--default-font-family: var(--font-num);');
    expect(css).toContain('--font-sans: var(--font-ui);');
  });

  it('gives every bundled face the same metrics, under our own names', () => {
    const faces = read('./fonts.css').match(/@font-face\s*{[^}]*}/g) ?? [];
    expect(faces.length).toBeGreaterThan(0);
    for (const face of faces) {
      expect(face).toContain("font-family: 'Allotr ");
      expect(face).toContain('ascent-override: 102%;');
      expect(face).toContain('descent-override: 30%;');
      expect(face).toContain('line-gap-override: 0%;');
    }
  });

  it('keeps text readable on the raised surface of every theme', () => {
    expect(css).toContain(
      '--color-raised: color-mix(in srgb, var(--canvas), var(--card));',
    );
    // `color-mix` in sRGB with no percentages is the mean of each channel.
    const channels = (hex: string) =>
      [1, 3, 5].map((at) => Number(`0x${hex.slice(at, at + 2)}`));
    const mix = (a: string, b: string) => {
      const other = channels(b);
      const mean = channels(a).map((value, i) =>
        Math.round((value + (other[i] ?? 0)) / 2),
      );
      return `#${mean.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
    };
    const low = PALETTE_THEMES.flatMap(({ id, resolved: { roles } }) =>
      (['text', 'text-muted'] as const).flatMap((role) => {
        const ratio = contrastRatio(roles[role], mix(roles.canvas, roles.card));
        return ratio < 4.5 ? [`${id} ${role} ${String(ratio)}`] : [];
      }),
    );
    expect(low).toEqual([]);
  });
});

// React Aria marks states with data attributes that Tailwind has no variant
// for, and Tailwind drops a class with an unknown variant silently.
const reactAriaStates = [
  'selected',
  'pressed',
  'hovered',
  'focused',
  'entering',
  'exiting',
  'dragging',
  'drop-target',
  'allows-dragging',
  'pending',
  'expanded',
  'resizing',
  'outside-month',
  'unavailable',
] as const;

function sources(dir: URL): string[] {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f))
    .map((f) => readFileSync(join(dir.pathname, f), 'utf8'));
}

describe('state variants', () => {
  const code = sources(new URL('./', import.meta.url)).join('\n');
  it.each(reactAriaStates)('declares %s: wherever a class uses it', (state) => {
    const used = new RegExp(`[\\s'"\`:]${state}:[a-z!\\[-]`).test(code);
    if (used) expect(css).toContain(`@custom-variant ${state} (`);
  });
});

describe('the sources', () => {
  // WebKit takes `ch` for half an em with the bundled fonts, so text sized by
  // it is cut on an iPhone. `chars()` in row-columns.ts counts in cubes.
  it('size nothing in ch', () => {
    const root = new URL('.', import.meta.url).pathname;
    const found = readdirSync(root, { recursive: true, encoding: 'utf8' })
      .filter((path) => /\.(tsx?|css)$/.test(path) && !path.includes('.test.'))
      .filter((path) =>
        /[\d}]ch\b/.test(readFileSync(join(root, path), 'utf8')),
      );
    expect(found).toEqual([]);
  });
});
