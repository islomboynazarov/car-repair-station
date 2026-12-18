"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const index_1 = require("../index");
const db_1 = require("./db");
/**
 * Returns a configured Express application instance backed by the test database.
 *
 * Import this in integration tests and pass it to Supertest's `request()`.
 * The app is created with `testPrisma` so all database operations target
 * the isolated `test.db` rather than `dev.db`.
 */
const app = (0, index_1.createApp)(db_1.testPrisma);
exports.default = app;
