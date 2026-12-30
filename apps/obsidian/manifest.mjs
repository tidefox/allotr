// The plugin's manifest. build.mjs ships it; run directly, it writes
// ./manifest.json (git-ignored), which the Obsidian ESLint rules read.
//   node manifest.mjs
// The version is package.json's plus the commit it was built from, such as
// 0.1.0-dev+1a2b3c4, or +1a2b3c4.dirty with uncommitted changes. The release
// workflow sets ALLOTR_RELEASE=1 to ship the version alone.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const { version: baseVersion } = JSON.parse(
  readFileSync(join(import.meta.dirname, 'package.json'), 'utf8'),
);

function git(...args) {
  return execFileSync('git', args, {
    cwd: import.meta.dirname,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }).trim();
}

function buildVersion() {
  if (process.env.ALLOTR_RELEASE === '1') return baseVersion;
  try {
    const commit = git('rev-parse', '--short=7', 'HEAD');
    // Documentation is not part of the build.
    const changes = git(
      'status',
      '--porcelain',
      '--',
      ':/',
      ':(top,exclude)*.md',
    );
    return `${baseVersion}+${commit}${changes === '' ? '' : '.dirty'}`;
  } catch {
    // A source archive has no git history.
    return `${baseVersion}+unknown`;
  }
}

export const manifest = {
  id: 'allotr',
  name: 'Allotr',
  version: buildVersion(),
  minAppVersion: '1.13.0',
  description:
    'Budget from paycheck to paycheck: see what you can spend today, with savings and bill money kept apart.',
  author: 'tidefox',
  authorUrl: 'https://github.com/tidefox',
  isDesktopOnly: false,
};

if (resolve(process.argv[1] ?? '') === import.meta.filename) {
  writeFileSync(
    join(import.meta.dirname, 'manifest.json'),
    JSON.stringify(manifest, null, 2) + '\n',
  );
}
