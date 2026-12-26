// The Obsidian community-plugin rules, with type information. The root ESLint
// config ignores spikes/. Run `node manifest.mjs` first (`pnpm lint` does).
import { defineConfig, globalIgnores } from 'eslint/config';
import obsidianmd from 'eslint-plugin-obsidianmd';

export default defineConfig([
  // Build output, and the Node scripts that build and drive the plugin.
  globalIgnores(['dist/', 'gen/', 'harness/', 'build.mjs', 'manifest.mjs']),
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
