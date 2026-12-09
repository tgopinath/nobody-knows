import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['firebase/tests/**/*.test.ts', 'firebase/tests/**/*.test.ts', 'src/**/*.test.ts'],
    testTimeout: 60_000,
    hookTimeout: 120_000,
  },
});
