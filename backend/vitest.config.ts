import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Run migration once before all test files (avoids SQLite contention)
    globalSetup: ['./tests/globalSetup.ts'],
    // Run test files sequentially to avoid SQLite database locking
    // (all test files share the same test.db)
    pool: 'forks',
    poolOptions: {
      forks: {
        singleFork: true,
      },
    },
    env: {
      DATABASE_URL: 'file:./prisma/test.db',
      JWT_SECRET: 'test-secret-key-for-testing',
    },
    coverage: {
      provider: 'v8',
      include: ['src/services/WorkOrderStateMachine.ts'],
      thresholds: {
        branches: 100,
      },
    },
  },
});
