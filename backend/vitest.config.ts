import { defineConfig } from 'vitest/config';
import path from 'path';

// Use process.pid to get a unique DB per test invocation.
// This prevents conflicts when multiple npm test processes run simultaneously.
// globalSetup.ts runs in the same main vitest process, so process.pid matches there too.
const testDbPath = path.resolve(process.cwd(), `prisma/test-${process.pid}.db`);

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
      DATABASE_URL: `file:${testDbPath}`,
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
