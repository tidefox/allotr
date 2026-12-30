// The Obsidian community-plugin rules, with type information, for the plugin
// shell. The UI, API and scripts are linted by the root config, with its
// stricter rules, through `pnpm run lint:app` at the repository root: ESLint
// takes the config nearest to a file, so that run names the root one.
// Run `node manifest.mjs` first (`pnpm lint` does).
import { defineConfig, globalIgnores } from 'eslint/config';
import obsidianmd from 'eslint-plugin-obsidianmd';

export default defineConfig([
  // Build output, and the Node scripts that build and drive the plugin.
  globalIgnores([
    'dist/',
    'gen/',
    'harness/',
    'build.mjs',
    'manifest.mjs',
    'scripts/',
    'src/ui/',
    'src/api/',
    'vite.config.ts',
  ]),
  ...obsidianmd.configs.recommended,
  {
    languageOptions: {
      parserOptions: {
        projectService: { allowDefaultProject: ['eslint.config.mjs'] },
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
]);
