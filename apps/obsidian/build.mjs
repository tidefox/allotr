// Builds the Obsidian plugin: one CommonJS main.js (obsidian external,
// everything else bundled; wasm, fonts and CSS inlined) plus manifest.json.
//   node build.mjs [--skip-web]   (--skip-web reuses gen/webdist)
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { gzipSync } from 'node:zlib';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { manifest } from './manifest.mjs';

const here = import.meta.dirname;
const root = resolve(here, '../..');
const out = resolve(root, 'docs/drafts/obsidian/build/allotr');
const gen = join(here, 'gen');
const webDist = join(gen, 'webdist');
mkdirSync(gen, { recursive: true });

// 1. The UI's CSS, built by Vite + Tailwind.
if (!process.argv.includes('--skip-web')) {
  execFileSync('npx', ['vite', 'build', '--outDir', webDist, '--emptyOutDir'], {
    cwd: here,
    stdio: 'inherit',
  });
}
const assets = join(webDist, 'assets');
const cssFile = readdirSync(assets).find((f) => f.endsWith('.css'));
if (cssFile === undefined) throw new Error('no CSS in the web build');
let css = readFileSync(join(assets, cssFile), 'utf8');

// 2. Fonts (src/ui/fonts.css) are inlined with their licence texts; they go to
// document.head at runtime, as @font-face is ignored inside a shadow root.
const fontFaces = [...css.matchAll(/@font-face\{[^}]*\}/g)].map((m) => m[0]);
css = css.replace(/@font-face\{[^}]*\}\s*/g, '');
const licences = [
  '@fontsource-variable/jetbrains-mono',
  '@fontsource/ibm-plex-sans-thai',
  '@fontsource-variable/geist-mono',
].map((pkg) =>
  readFileSync(join(here, 'node_modules', pkg, 'LICENSE'), 'utf8').trim(),
);
const fontCss = [
  `/*\n${licences.join('\n\n')}\n*/`,
  ...fontFaces.map((face) =>
    face.replace(/url\(["']?([^"')]+)["']?\)/, (match, url) => {
      // Vite inlines a small file itself.
      if (url.startsWith('data:')) return match;
      const file = join(webDist, url.replace(/^\//, ''));
      return `url(data:font/woff2;base64,${readFileSync(file).toString('base64')})`;
    }),
  ),
].join('\n');

// 3. @property rules are ignored in shadow roots: hoist them to document.head.
const properties = [...css.matchAll(/@property\s+--[a-z0-9-]+\{[^}]*\}/g)].map(
  (m) => m[0],
);
css = css.replace(/@property\s+--[a-z0-9-]+\{[^}]*\}/g, '');

// 4. Selectors: there is no <html>/<body>/:root inside a shadow root. The
// wrapper `.ar` plays all three (it carries data-theme etc.), and `:host`
// keeps the inherited defaults. Viewport units become the leaf's size.
const before = css.length;
// `html{font-size:100%}` is unlayered while `body{font-size:var(--fs-base)}`
// sits in @layer base, so on the shared `.ar` the 16 px root size would win
// and every element without its own text size would grow. The root size is
// what `:host{all:initial}` already gives; drop it.
const rootSize = /(^|[},])(html\{[^}]*?)font-size:100%;?/;
if (!rootSize.test(css))
  throw new Error('html{font-size:100%} not found; check the .ar font size');
css = css.replace(rootSize, '$1$2');
css = css
  .replaceAll('html,:host{', ':host,.ar{')
  .replaceAll(':root,:host{', '.ar,:host{')
  .replaceAll('html::-webkit-scrollbar', '.ar::-webkit-scrollbar')
  .replace(/(^|[},])html\{/g, '$1.ar{')
  .replace(/(^|[},])body\{/g, '$1.ar{')
  .replace(/:root\b/g, '.ar')
  // Values only: `.max-h-\[84dvh\]` is a class name and must keep matching.
  .replace(/(\d+(?:\.\d+)?)dvh(?!\\\])/g, '$1%');
const leftovers = css.match(/(?:^|[},\s])(?:html|body)(?=[\s,{:\[])|:root/g);
if (leftovers)
  throw new Error(
    `unrewritten selectors: ${[...new Set(leftovers)].join(' | ')}`,
  );
writeFileSync(
  join(gen, 'css.json'),
  JSON.stringify({ appCss: css, fontCss, propertyCss: properties.join('\n') }),
);
console.log(
  `css: ${before} -> ${css.length} bytes, fonts ${fontCss.length}, @property rules ${properties.length}`,
);

// 5. Migrations, unchanged, as strings.
const migrationFiles = readdirSync(join(root, 'migrations'))
  .filter((f) => f.endsWith('.sql'))
  .sort();
const migrationData = migrationFiles.map((name) => ({
  name,
  sql: readFileSync(join(root, 'migrations', name), 'utf8'),
}));

const require = createRequire(import.meta.url);
const racDir = dirname(
  require.resolve('react-aria-components/package.json', {
    paths: [here],
  }),
);

// Files read from inside packages, past their public exports: a dependency
// bump can move them, so fail here and say which one.
function internalFile(dir, file) {
  const path = join(dir, file);
  if (!existsSync(path)) {
    const { name, version } = JSON.parse(
      readFileSync(join(dir, 'package.json'), 'utf8'),
    );
    throw new Error(
      `${name}@${version} no longer has ${file}; update its path in apps/obsidian/build.mjs`,
    );
  }
  return path;
}
const packageDir = (pkg) =>
  dirname(require.resolve(`${pkg}/package.json`, { paths: [racDir] }));

// react-aria's umbrella entry is huge; PortalProvider has its own ESM file, and
// it is the same module instance react-aria-components' overlays read.
const reactAria = internalFile(
  packageDir('react-aria'),
  'dist/exports/PortalProvider.mjs',
);
// sql.js does not export its package.json.
const wasmFile = internalFile(
  join(here, 'node_modules/sql.js'),
  'dist/sql-wasm-browser.wasm',
);
const wasmBase64 = readFileSync(wasmFile).toString('base64');

// react-aria has opt-in shadow DOM support (ariaHideOutside, FocusScope, ...):
// without it a modal popover marks the whole <body> inert, which locks focus
// out of the popover (and would lock Obsidian's own UI).
const shadowFlag = internalFile(
  packageDir('react-stately'),
  'dist/private/flags/flags.mjs',
);

// Obsidian reads and parses all of main.js at every launch, so parts of
// libraries that the plugin cannot reach are swapped for small stubs. Each stub
// is checked against the metafile after the build: a dependency bump that moves
// a file fails the build instead of quietly bundling it again.

// react-aria ships its own strings in 34 languages; the interface is English.
// A stub exports `undefined`, not an empty object: LocalizedStringDictionary
// drops falsy entries and so answers any other locale with en-US. An empty
// object would be kept and would throw on the first lookup.
const stringDictionary = internalFile(
  dirname(
    require.resolve('@internationalized/string', {
      paths: [packageDir('react-aria')],
    }),
  ),
  'private/LocalizedStringDictionary.mjs',
);
if (
  !/filter\(\(\[, v\]\)\s*=>\s*v\)/.test(readFileSync(stringDictionary, 'utf8'))
)
  throw new Error(
    '@internationalized/string no longer drops empty locales; check the intl stubs in apps/obsidian/build.mjs',
  );
const intlFile =
  /[\\/]react-(?:aria|aria-components|stately)[\\/]dist[\\/]private[\\/]intl[\\/].*\.mjs$/;

// `import { z } from 'zod'` keeps every export of zod, used or not.
// Locales: only English, which zod loads itself for its error messages.
const zodLocales = /[\\/]zod[\\/]v4[\\/]locales[\\/]index\.js$/;
const zodLocalesStub = "export { default as en } from './en.js';";
// z.compile: nothing calls it. A new export of this file fails the build with
// "No matching export"; add it here.
const zodCompile = /[\\/]zod[\\/]v4[\\/]core[\\/]compile\.js$/;
const zodCompileStub = `
export const INVALID = Symbol.for('zod.compile.invalid');
export class ZodCompileAsyncError extends Error {}
export class ZodCompileUnsupportedError extends Error {}
const absent = () => {
  throw new Error('z.compile is left out of this build (apps/obsidian/build.mjs)');
};
export { absent as compile, absent as compileFn, absent as withParser };
`;

// 6. The plugin's esbuild resolutions. A `node:` import fails the build.
const plugin = {
  name: 'allotr',
  setup(b) {
    b.onResolve({ filter: /^allotr:shadow-flag$/ }, () => ({
      path: shadowFlag,
    }));
    b.onResolve({ filter: /^react-aria$/ }, () => ({ path: reactAria }));
    b.onLoad({ filter: intlFile }, (a) =>
      basename(a.path) === 'en-US.mjs'
        ? undefined
        : { contents: 'export default undefined;', loader: 'js' },
    );
    b.onLoad({ filter: zodLocales }, (a) => ({
      contents: zodLocalesStub,
      resolveDir: dirname(a.path),
      loader: 'js',
    }));
    b.onLoad({ filter: zodCompile }, () => ({
      contents: zodCompileStub,
      loader: 'js',
    }));
    b.onResolve({ filter: /^virtual:/ }, (a) => ({
      path: a.path,
      namespace: 'virtual',
    }));
    b.onLoad({ filter: /^virtual:wasm$/, namespace: 'virtual' }, () => ({
      contents: `export default ${JSON.stringify(wasmBase64)};`,
      loader: 'js',
    }));
    b.onLoad({ filter: /^virtual:migrations$/, namespace: 'virtual' }, () => ({
      contents: `export const migrations = ${JSON.stringify(migrationData)};`,
      loader: 'js',
    }));
    b.onLoad({ filter: /^virtual:css$/, namespace: 'virtual' }, () => {
      const c = JSON.parse(readFileSync(join(gen, 'css.json'), 'utf8'));
      return {
        contents: `export const appCss = ${JSON.stringify(c.appCss)};\nexport const fontCss = ${JSON.stringify(c.fontCss)};\nexport const propertyCss = ${JSON.stringify(c.propertyCss)};`,
        loader: 'js',
      };
    });
  },
};

const mainJs = join(here, 'dist/main.js');
const note = `built ${new Date().toISOString().slice(0, 16)}Z`;
const result = await build({
  entryPoints: [join(here, 'src/plugin/main.ts')],
  outfile: mainJs,
  bundle: true,
  platform: 'browser',
  format: 'cjs',
  target: 'es2022',
  external: ['obsidian'],
  // The `@/` alias and JSX setting.
  tsconfig: join(here, 'tsconfig.json'),
  minify: !process.argv.includes('--no-minify'),
  legalComments: 'none',
  metafile: true,
  logLevel: 'warning',
  define: {
    'process.env.NODE_ENV': '"production"',
    'import.meta.env.DEV': 'false',
    'import.meta.env.PROD': 'true',
    'import.meta.env.MODE': '"production"',
    __BUNDLE_NOTE__: JSON.stringify(note),
    __PLUGIN_VERSION__: JSON.stringify(manifest.version),
  },
  plugins: [plugin],
});
writeFileSync(join(here, 'dist/meta.json'), JSON.stringify(result.metafile));

// One copy of each library that keeps state in module scope or React context.
// A second copy still builds, then fails at run time ("No QueryClient set").
const singletons = [
  'react',
  'react-dom',
  '@tanstack/react-query',
  '@tanstack/react-router',
  'react-aria',
  'react-aria-components',
  'react-stately',
];
const duplicates = singletons.flatMap((name) => {
  const marker = `node_modules/${name}/`;
  const copies = new Set(
    Object.keys(result.metafile.inputs)
      .filter((input) => input.includes(marker))
      .map((input) =>
        input.slice(0, input.lastIndexOf(marker) + marker.length),
      ),
  );
  return copies.size === 1
    ? []
    : [`${name}: ${copies.size} copies ${[...copies].join(' ')}`];
});
if (duplicates.length > 0)
  throw new Error(`expected one copy of each:\n${duplicates.join('\n')}`);

// What the stubs above must have achieved.
const inputs = Object.keys(result.metafile.inputs);
const stubbed = [
  ['react-aria strings', intlFile],
  ['zod locales', zodLocales],
  ['zod compile', zodCompile],
];
for (const [what, filter] of stubbed)
  if (!inputs.some((input) => filter.test(input)))
    throw new Error(
      `the ${what} stub matched nothing; update it in apps/obsidian/build.mjs`,
    );
const strays = [
  ...inputs.filter(
    (input) =>
      /[\\/]zod[\\/].*[\\/]locales[\\/](?!(?:index|en)\.)/.test(input) ||
      // A dictionary that moved or changed its extension.
      (/[\\/]intl[\\/].*[a-z]{2}-[A-Z]{2}\./.test(input) &&
        !intlFile.test(input)),
  ),
  // en-US is what every locale falls back to, so each group of strings needs it.
  ...inputs
    .filter((input) => intlFile.test(input))
    .map((input) => join(dirname(input), 'en-US.mjs'))
    .filter((english) => !inputs.includes(english)),
];
if (strays.length > 0)
  throw new Error(
    `unexpected or missing locale files; check the stubs in apps/obsidian/build.mjs:\n${[...new Set(strays)].join('\n')}`,
  );

// 7. Audit: no Node built-ins, no network URLs the code would fetch.
let js = readFileSync(mainJs, 'utf8');
const requires = [
  ...new Set([...js.matchAll(/require\(["']([^"']+)["']\)/g)].map((m) => m[1])),
];
const badRequires = requires.filter((r) => r !== 'obsidian');
const urls = [
  ...new Set([...js.matchAll(/https?:\/\/[a-z0-9.-]+/gi)].map((m) => m[0])),
];
console.log('require() targets:', requires, 'bad:', badRequires);
writeFileSync(
  join(here, 'dist/audit.json'),
  JSON.stringify({ requires, urls }, null, 2),
);
if (badRequires.length > 0)
  throw new Error(`unexpected require(): ${badRequires.join(', ')}`);

// 8. Output folder.
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(mainJs, join(out, 'main.js'));
writeFileSync(
  join(out, 'manifest.json'),
  JSON.stringify(manifest, null, 2) + '\n',
);
const raw = readFileSync(join(out, 'main.js'));
const sizes = {
  raw: raw.length,
  gzip: gzipSync(raw).length,
  wasmRaw: Buffer.from(wasmBase64, 'base64').length,
  appCss: css.length,
  fontCss: fontCss.length,
};
writeFileSync(join(here, 'dist/sizes.json'), JSON.stringify(sizes, null, 2));
console.log(sizes);

// 9. Size budget: Obsidian parses all of main.js at every launch, also on
// phones. Keep the limit a little above the current size.
const budget = 4_050_000;
if (!process.argv.includes('--no-minify') && sizes.raw > budget)
  throw new Error(
    `main.js is ${sizes.raw} bytes, over the budget of ${budget}. Obsidian parses all of it at every launch. See what grew in apps/obsidian/dist/meta.json and leave it out; if the growth is wanted, raise \`budget\` in apps/obsidian/build.mjs and say why in the pull request.`,
  );
