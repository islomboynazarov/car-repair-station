"use strict";
/**
 * Integration tests for AuditLogService.
 *
 * These tests run against a real SQLite test.db (via testPrisma) so that FK
 * constraints on AuditLog.workOrderId are satisfied and the actual Prisma
 * query path is exercised.
 *
 * Pattern: WorkOrderStateMachine stays pure (no DB I/O). After a successful
 * transition() or rollback() call the caller is responsible for persisting the
 * new status and then calling createEntry() — that is exactly what these tests
 * demonstrate.
 */
Object.defineProperty(exports, "__esModule", { value: true });
const vitest_1 = require("vitest");
const db_1 = require("../test-helpers/db");
const AuditLogService_1 = require("../services/AuditLogService");
// IDs of seeded records shared across all tests in this suite.
let workOrderId;
// ---------------------------------------------------------------------------
// Seed helpers
// ---------------------------------------------------------------------------
async function seedTestFixtures() {
    // Employee — used as advisorId (WorkOrder.advisorId is a plain String column
    // with no FK in the schema, but we seed a real row for realism).
    const employee = await db_1.testPrisma.employee.create({
        data: {
            fullName: 'Test Advisor',
            role: 'ADVISOR',
            hourlyRate: 25.0,
            passwordHash: '$2b$10$placeholder',
        },
    });
    // Customer — required because Vehicle has a FK to Customer.
    const customer = await db_1.testPrisma.customer.create({
        data: {
            fullName: 'Test Customer',
            phone: '+1-555-0100-audit',
        },
    });
    // Vehicle — required because WorkOrder has a FK to Vehicle.
    const vehicle = await db_1.testPrisma.vehicle.create({
        data: {
            customerId: customer.id,
            make: 'Toyota',
            model: 'Camry',
            year: 2020,
            vin: 'AUDIT-TEST-VIN-001',
            licensePlate: 'AUDIT01',
            mileage: 30000,
            color: 'Silver',
        },
    });
    // WorkOrder — required because AuditLog has a FK to WorkOrder.
    const workOrder = await db_1.testPrisma.workOrder.create({
        data: {
            vehicleId: vehicle.id,
            advisorId: employee.id,
            intakeDate: new Date('2026-12-18T09:00:00Z'),
            complaint: 'Strange noise from engine',
            status: 'Appointment',
        },
    });
    workOrderId = workOrder.id;
}
async function cleanupTestFixtures() {
    // Delete in FK-safe order.
    await db_1.testPrisma.auditLog.deleteMany();
    await db_1.testPrisma.workOrder.deleteMany();
    await db_1.testPrisma.vehicle.deleteMany();
    await db_1.testPrisma.customer.deleteMany();
    await db_1.testPrisma.employee.deleteMany();
}
// ---------------------------------------------------------------------------
// Suite setup / teardown
// ---------------------------------------------------------------------------
(0, vitest_1.beforeAll)(async () => {
    await (0, db_1.setupTestDb)();
    await cleanupTestFixtures(); // ensure a clean slate in case prior runs left data
    await seedTestFixtures();
});
(0, vitest_1.beforeEach)(async () => {
    // Remove any AuditLog rows inserted by previous tests so each test starts
    // with a known row count of zero.
    await db_1.testPrisma.auditLog.deleteMany();
});
(0, vitest_1.afterAll)(async () => {
    await cleanupTestFixtures();
    await (0, db_1.teardownTestDb)();
});
// ---------------------------------------------------------------------------
// TC-ALS-01: STATUS_CHANGE action
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('createEntry — STATUS_CHANGE', () => {
    (0, vitest_1.it)('inserts exactly one AuditLog row with correct fromValue, toValue, and actorId', async () => {
        const actorId = 'actor-status-test';
        await (0, AuditLogService_1.createEntry)(db_1.testPrisma, {
            workOrderId,
            actorId,
            action: 'STATUS_CHANGE',
            fromValue: 'Appointment',
            toValue: 'WorkOrder',
        });
        const rows = await db_1.testPrisma.auditLog.findMany({
            where: { workOrderId, actorId },
        });
        (0, vitest_1.expect)(rows).toHaveLength(1);
        const row = rows[0];
        (0, vitest_1.expect)(row.action).toBe('STATUS_CHANGE');
        (0, vitest_1.expect)(row.fromValue).toBe('Appointment');
        (0, vitest_1.expect)(row.toValue).toBe('WorkOrder');
        (0, vitest_1.expect)(row.actorId).toBe(actorId);
        (0, vitest_1.expect)(row.workOrderId).toBe(workOrderId);
        // createdAt is set by Prisma default; verify it is a valid Date.
        (0, vitest_1.expect)(row.createdAt).toBeInstanceOf(Date);
        (0, vitest_1.expect)(row.reason).toBeNull();
    });
});
// ---------------------------------------------------------------------------
// TC-ALS-02: AMOUNT_CHANGE action
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('createEntry — AMOUNT_CHANGE', () => {
    (0, vitest_1.it)('inserts a row with numeric string fromValue and toValue', async () => {
        const actorId = 'actor-amount-test';
        await (0, AuditLogService_1.createEntry)(db_1.testPrisma, {
            workOrderId,
            actorId,
            action: 'AMOUNT_CHANGE',
            fromValue: '0',
            toValue: '350.50',
        });
        const rows = await db_1.testPrisma.auditLog.findMany({
            where: { workOrderId, actorId },
        });
        (0, vitest_1.expect)(rows).toHaveLength(1);
        const row = rows[0];
        (0, vitest_1.expect)(row.action).toBe('AMOUNT_CHANGE');
        (0, vitest_1.expect)(row.fromValue).toBe('0');
        (0, vitest_1.expect)(row.toValue).toBe('350.50');
        (0, vitest_1.expect)(row.actorId).toBe(actorId);
    });
});
// ---------------------------------------------------------------------------
// TC-ALS-03: ROLLBACK action
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('createEntry — ROLLBACK', () => {
    (0, vitest_1.it)('inserts a row with a non-null reason', async () => {
        const actorId = 'actor-rollback-test';
        const rollbackReason = 'Customer requested reversal of diagnostic decision';
        await (0, AuditLogService_1.createEntry)(db_1.testPrisma, {
            workOrderId,
            actorId,
            action: 'ROLLBACK',
            fromValue: 'Ready',
            toValue: 'InProgress',
            reason: rollbackReason,
        });
        const rows = await db_1.testPrisma.auditLog.findMany({
            where: { workOrderId, actorId },
        });
        (0, vitest_1.expect)(rows).toHaveLength(1);
        const row = rows[0];
        (0, vitest_1.expect)(row.action).toBe('ROLLBACK');
        (0, vitest_1.expect)(row.reason).not.toBeNull();
        (0, vitest_1.expect)(row.reason).toBe(rollbackReason);
        (0, vitest_1.expect)(row.fromValue).toBe('Ready');
        (0, vitest_1.expect)(row.toValue).toBe('InProgress');
    });
});
// ---------------------------------------------------------------------------
// TC-ALS-04: Optional fields default to null
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('createEntry — optional field defaults', () => {
    (0, vitest_1.it)('stores null for omitted fromValue, toValue, and reason', async () => {
        const actorId = 'actor-nulls-test';
        await (0, AuditLogService_1.createEntry)(db_1.testPrisma, {
            workOrderId,
            actorId,
            action: 'STATUS_CHANGE',
        });
        const row = await db_1.testPrisma.auditLog.findFirstOrThrow({
            where: { workOrderId, actorId },
        });
        (0, vitest_1.expect)(row.fromValue).toBeNull();
        (0, vitest_1.expect)(row.toValue).toBeNull();
        (0, vitest_1.expect)(row.reason).toBeNull();
    });
});
