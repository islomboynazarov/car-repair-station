import { createApp } from '../index';
import { testPrisma } from './db';

/**
 * Returns a configured Express application instance backed by the test database.
 *
 * Import this in integration tests and pass it to Supertest's `request()`.
 * The app is created with `testPrisma` so all database operations target
 * the isolated `test.db` rather than `dev.db`.
 */
const app = createApp(testPrisma);

export default app;
