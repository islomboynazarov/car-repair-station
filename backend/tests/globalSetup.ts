import { execSync } from 'child_process';
import path from 'path';

export default function setup() {
  // Run migration once before all test files
  execSync('npx prisma migrate deploy', {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env },
    stdio: 'pipe'
  });
}
