"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.testPrisma = exports.TEST_DB_URL = void 0;
exports.setupTestDb = setupTestDb;
exports.teardownTestDb = teardownTestDb;
const client_1 = require("@prisma/client");
const child_process_1 = require("child_process");
const path_1 = __importDefault(require("path"));
const fs_1 = __importDefault(require("fs"));
// Use an absolute path so both PrismaClient and the Prisma CLI resolve the same file,
// regardless of how relative-path resolution differs between the two.
// process.cwd() is the backend/ directory when tests are run via `npm --prefix backend test`.
const TEST_DB_PATH = path_1.default.join(process.cwd(), 'prisma', 'test.db');
exports.TEST_DB_URL = `file:${TEST_DB_PATH}`;
// Create a singleton PrismaClient pointed at test.db.
// Passing the URL directly to the constructor avoids any reliance on the
// DATABASE_URL environment variable.
exports.testPrisma = new client_1.PrismaClient({
    datasources: {
        db: {
            url: exports.TEST_DB_URL,
        },
    },
});
/**
 * Run all pending Prisma migrations against test.db.
 * Call this in a `beforeAll` hook for integration test suites.
 */
async function setupTestDb() {
    (0, child_process_1.execSync)('npx prisma migrate deploy', {
        env: { ...process.env, DATABASE_URL: exports.TEST_DB_URL },
        cwd: process.cwd(),
        stdio: 'pipe',
    });
}
/**
 * Disconnect the test PrismaClient and optionally remove test.db.
 * Call this in an `afterAll` hook for integration test suites.
 */
async function teardownTestDb(deleteDb = false) {
    await exports.testPrisma.$disconnect();
    if (deleteDb && fs_1.default.existsSync(TEST_DB_PATH)) {
        fs_1.default.unlinkSync(TEST_DB_PATH);
    }
}
