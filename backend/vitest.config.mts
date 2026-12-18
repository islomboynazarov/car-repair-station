import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/__tests__/**/*.test.ts'],
    // Run test files sequentially to prevent concurrent access to the shared SQLite test.db.
    // Multiple test suites each clean and re-seed the database in their beforeAll/afterAll hooks;
    // parallel execution would cause FK constraint violations and lost seed data.
    fileParallelism: false,
    coverage: {
      provider: 'v8',
    },
  },
});
