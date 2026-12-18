import { PrismaClient } from '@prisma/client';
import { execSync } from 'child_process';
import path from 'path';
import fs from 'fs';

// Use an absolute path so both PrismaClient and the Prisma CLI resolve the same file,
// regardless of how relative-path resolution differs between the two.
// process.cwd() is the backend/ directory when tests are run via `npm --prefix backend test`.
const TEST_DB_PATH = path.join(process.cwd(), 'prisma', 'test.db');
export const TEST_DB_URL = `file:${TEST_DB_PATH}`;

// Create a singleton PrismaClient pointed at test.db.
// Passing the URL directly to the constructor avoids any reliance on the
// DATABASE_URL environment variable.
export const testPrisma = new PrismaClient({
  datasources: {
    db: {
      url: TEST_DB_URL,
    },
  },
});

/**
 * Run all pending Prisma migrations against test.db.
 * Call this in a `beforeAll` hook for integration test suites.
 */
export async function setupTestDb(): Promise<void> {
  execSync('npx prisma migrate deploy', {
    env: { ...process.env, DATABASE_URL: TEST_DB_URL },
    cwd: process.cwd(),
    stdio: 'pipe',
  });
}

/**
 * Disconnect the test PrismaClient and optionally remove test.db.
 * Call this in an `afterAll` hook for integration test suites.
 */
export async function teardownTestDb(deleteDb = false): Promise<void> {
  await testPrisma.$disconnect();
  if (deleteDb && fs.existsSync(TEST_DB_PATH)) {
    fs.unlinkSync(TEST_DB_PATH);
  }
}
