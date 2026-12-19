import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Reads .env / .env.local so Azure benchmark credentials stay out of the extension.
    env: loadEnv('test', process.cwd(), ''),
    environment: 'node',
    include: ['tests/benchmark/**/*.test.ts'],
    testTimeout: 300_000,
    hookTimeout: 30_000,
    reporters: ['default'],
  },
});
