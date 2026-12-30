import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['firebase/tests/**/*.test.ts', 'firebase/tests/**/*.test.ts', 'src/**/*.test.ts'],
    // rules test files share one emulator and clear it between tests
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 120_000,
  },
});
