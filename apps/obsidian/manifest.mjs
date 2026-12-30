// The plugin's manifest. The version comes from package.json only. build.mjs
// ships it; run directly, it writes ./manifest.json (git-ignored), which the
// Obsidian ESLint rules read.
//   node manifest.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const { version } = JSON.parse(
  readFileSync(join(import.meta.dirname, 'package.json'), 'utf8'),
);

export const manifest = {
  id: 'allotr',
  name: 'Allotr',
  version,
  minAppVersion: '1.13.0',
  description:
    'Budget from paycheck to paycheck: see what you can spend today, with savings and bill money kept apart.',
  author: 'Allotr contributors',
  isDesktopOnly: false,
};

if (resolve(process.argv[1] ?? '') === import.meta.filename) {
  writeFileSync(
    join(import.meta.dirname, 'manifest.json'),
    JSON.stringify(manifest, null, 2) + '\n',
  );
}
