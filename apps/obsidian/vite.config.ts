import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// The plugin's build runs this for the CSS and fonts (apps/obsidian/build.mjs).
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: [
      {
        find: '@',
        replacement: fileURLToPath(new URL('./src/ui', import.meta.url)),
      },
    ],
  },
  // There is no page to build: the stylesheet is the only entry.
  build: { rolldownOptions: { input: 'src/ui/styles.css' } },
  test: {
    include: ['src/**/*.test.{ts,tsx}', 'scripts/**/*.test.ts'],
  },
});
