import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  // The app's pure logic (app/) is tested here too: it has no node_modules of its own.
  server: { fs: { allow: [here('..')] } },
  resolve: { alias: { 'fast-check': here('./node_modules/fast-check') } },
  test: {
    include: ['test/**/*.test.ts', '../app/test/**/*.test.ts'],
    environment: 'node',
    // Half the cores of the dev machine (16): 51 parallel files oversubscribed it, and the image and
    // property tests then ran past their 5 s limits while a native build was running.
    maxWorkers: 8,
  },
});
