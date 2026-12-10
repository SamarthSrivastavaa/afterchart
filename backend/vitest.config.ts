import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  // The app's pure logic (app-src/, later app/) is tested here too: it has no node_modules of its own.
  server: { fs: { allow: [here('..')] } },
  resolve: { alias: { 'fast-check': here('./node_modules/fast-check') } },
  test: {
    include: ['test/**/*.test.ts', '../app-src/test/**/*.test.ts'],
    environment: 'node',
  },
});
