import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    environment: 'node',
    testTimeout: 20000,
    hookTimeout: 20000,
    include: ['src/**/*.test.ts'],
    env: {
      // Fake, test-only values. Never reuse these outside Vitest.
      BETTER_AUTH_SECRET: 'test-only-fake-secret-not-for-real-use-0123456789',
      BETTER_AUTH_URL: 'http://localhost:3000',
    },
  },
})
