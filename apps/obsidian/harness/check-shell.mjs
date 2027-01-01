// What Obsidian evaluates at every launch is main.ts and everything it imports
// statically. This holds that to the shell: a value import that reaches React,
// Zod, Hono, Kysely, SQLite, the CSS or the app (src/ui, src/api, packages)
// fails here. Reads dist/meta.json, so run it after a build.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ENTRY = 'src/plugin/main.ts';
/** Everything the shell may reach. Add a module here only if it is cheap and imports nothing that is not listed. */
const ALLOWED = new Set([
  ENTRY,
  'src/plugin/loading.ts',
  'src/plugin/layout.ts',
]);

const meta = JSON.parse(
  readFileSync(join(import.meta.dirname, '../dist/meta.json'), 'utf8'),
);
if (meta.inputs[ENTRY] === undefined) {
  console.log(`FAIL ${ENTRY} is not in dist/meta.json`);
  process.exit(1);
}

const problems = [];
const seen = new Set();
const deferred = new Set();
const walk = (file, chain) => {
  if (seen.has(file)) return;
  seen.add(file);
  for (const { path, kind, external } of meta.inputs[file].imports) {
    if (kind === 'dynamic-import') {
      deferred.add(path);
      continue;
    }
    if (external) {
      if (path !== 'obsidian') problems.push([...chain, path]);
      continue;
    }
    if (!ALLOWED.has(path)) problems.push([...chain, path]);
    else walk(path, [...chain, path]);
  }
};
walk(ENTRY, [ENTRY]);
if (!deferred.has('src/plugin/app.ts'))
  problems.push([ENTRY, 'no dynamic import of src/plugin/app.ts']);

for (const chain of problems)
  console.log(`FAIL reachable at launch: ${chain.join(' -> ')}`);
console.log(
  problems.length === 0
    ? `ALL PASS: ${seen.size} modules are evaluated at launch`
    : `${problems.length} FAILED`,
);
process.exit(problems.length === 0 ? 0 : 1);
