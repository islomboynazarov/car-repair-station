import { execSync } from 'child_process';
import path from 'path';
import fs from 'fs';

export default function setup() {
  const backendDir = path.resolve(__dirname, '..');
  const prismaDir = path.resolve(backendDir, 'prisma');

  // Use process.pid to match the DATABASE_URL in vitest.config.ts.
  // Both this file and vitest.config.ts execute in the same main vitest process,
  // so process.pid is identical in both — guaranteeing they reference the same DB file.
  const testDbPath = path.resolve(prismaDir, `test-${process.pid}.db`);
  const testDbUrl = `file:${testDbPath}`;

  // Clean up old test DBs (older than 1 hour) to avoid accumulation over time.
  try {
    const files = fs.readdirSync(prismaDir);
    for (const file of files) {
      if (file.match(/^test-\d+\.db(-journal|-wal|-shm)?$/)) {
        const f = path.join(prismaDir, file);
        const stat = fs.statSync(f);
        if (Date.now() - stat.mtimeMs > 3_600_000) {
          fs.unlinkSync(f);
        }
      }
    }
  } catch {
    // Ignore cleanup errors — they must not block the test run
  }

  // Delete the current run's DB file if it exists (from a previous failed run with same PID)
  for (const ext of ['', '-journal', '-wal', '-shm']) {
    const f = testDbPath + ext;
    if (fs.existsSync(f)) fs.unlinkSync(f);
  }

  // Run migrations with the unique DB URL.
  execSync('npx prisma migrate deploy', {
    cwd: backendDir,
    env: {
      ...process.env,
      DATABASE_URL: testDbUrl,
    },
    stdio: 'pipe',
  });

  // Verify the DB was created with actual schema content
  const stats = fs.statSync(testDbPath);
  if (stats.size === 0) {
    throw new Error(`Migration failed: ${testDbPath} is empty after migrate deploy`);
  }
}
