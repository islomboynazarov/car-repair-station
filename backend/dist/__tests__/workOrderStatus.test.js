"use strict";
/**
 * Integration tests for INC-09 — Work Order State Transition API.
 *
 * Covers PATCH /api/work-orders/:id/status
 *
 * TC-WS-01: Appointment → WorkOrder returns 200; AuditLog STATUS_CHANGE created
 * TC-WS-02: WorkOrder → InProgress returns 200
 * TC-WS-03: Appointment → InProgress (skip) returns 409
 * TC-WS-04: InProgress → Cancelled returns 409 (cancel blocked at/after InProgress)
 * TC-WS-05: Appointment → Cancelled without cancelReason returns 400
 * TC-WS-06: Ready → Paid when totalAmount != paidAmount returns 409
 * TC-WS-07: ADVISOR attempting rollback (backward transition) returns 403
 * TC-WS-08: ADMIN rollback with reason returns 200; AuditLog ROLLBACK created
 * TC-WS-09: ADMIN rollback without reason returns 400
 * TC-WS-10: Closed → any transition returns 409 (terminal state)
 * TC-WS-11a: MECHANIC can transition their assigned WO WorkOrder → InProgress (200)
 * TC-WS-11b: MECHANIC targeting another mechanic's WO receives 403
 * TC-WS-12: Returns 404 for unknown work order id
 * TC-WS-13: Returns 400 for invalid/missing status value
 * TC-WS-14: Returns 401 without authentication token
 * TC-WS-15: Appointment → Cancelled with cancelReason returns 200
 * TC-WS-16: OnHold → InProgress (resume) is a forward transition, not a rollback (200)
 */
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
process.env.JWT_SECRET = 'test-jwt-secret-inc09-ws';
const vitest_1 = require("vitest");
const supertest_1 = __importDefault(require("supertest"));
const db_1 = require("../test-helpers/db");
const app_1 = __importDefault(require("../test-helpers/app"));
const password_1 = require("../utils/password");
const jwt_1 = require("../utils/jwt");
// Token holders
let adminToken;
let advisorToken;
let mechanic1Token; // assigned mechanic
let mechanic2Token; // different mechanic
// Seeded IDs
let adminId;
let advisorId;
let mechanic1Id;
let mechanic2Id;
let vehicleId;
// ---------------------------------------------------------------------------
// Suite setup / teardown
// ---------------------------------------------------------------------------
(0, vitest_1.beforeAll)(async () => {
    await (0, db_1.setupTestDb)();
    // Clean up any leftovers from previous test suites
    await db_1.testPrisma.auditLog.deleteMany();
    await db_1.testPrisma.lineItem.deleteMany();
    await db_1.testPrisma.payment.deleteMany();
    await db_1.testPrisma.workOrder.deleteMany();
    await db_1.testPrisma.vehicle.deleteMany();
    await db_1.testPrisma.customer.deleteMany();
    await db_1.testPrisma.part.deleteMany();
    await db_1.testPrisma.service.deleteMany();
    await db_1.testPrisma.employee.deleteMany();
    // Create employees
    const adminHash = await (0, password_1.hashPassword)('AdminPass123!');
    const admin = await db_1.testPrisma.employee.create({
        data: { fullName: 'WS Test Admin', role: 'ADMIN', hourlyRate: 0, passwordHash: adminHash },
    });
    adminId = admin.id;
    adminToken = (0, jwt_1.signToken)({ sub: admin.id, role: 'ADMIN' });
    const advisorHash = await (0, password_1.hashPassword)('AdvPass456!');
    const advisor = await db_1.testPrisma.employee.create({
        data: { fullName: 'WS Test Advisor', role: 'ADVISOR', hourlyRate: 25, passwordHash: advisorHash },
    });
    advisorId = advisor.id;
    advisorToken = (0, jwt_1.signToken)({ sub: advisor.id, role: 'ADVISOR' });
    const mech1Hash = await (0, password_1.hashPassword)('Mech1Pass123!');
    const mechanic1 = await db_1.testPrisma.employee.create({
        data: { fullName: 'WS Test Mechanic 1', role: 'MECHANIC', hourlyRate: 20, passwordHash: mech1Hash },
    });
    mechanic1Id = mechanic1.id;
    mechanic1Token = (0, jwt_1.signToken)({ sub: mechanic1.id, role: 'MECHANIC' });
    const mech2Hash = await (0, password_1.hashPassword)('Mech2Pass456!');
    const mechanic2 = await db_1.testPrisma.employee.create({
        data: { fullName: 'WS Test Mechanic 2', role: 'MECHANIC', hourlyRate: 20, passwordHash: mech2Hash },
    });
    mechanic2Id = mechanic2.id;
    mechanic2Token = (0, jwt_1.signToken)({ sub: mechanic2.id, role: 'MECHANIC' });
    // Create customer and vehicle
    const customer = await db_1.testPrisma.customer.create({
        data: { fullName: 'WS Test Customer', phone: '+1-555-WS-0001' },
    });
    const vehicle = await db_1.testPrisma.vehicle.create({
        data: {
            customerId: customer.id,
            make: 'Toyota',
            model: 'Camry',
            year: 2023,
            vin: 'WS-TEST-VIN-00001',
            licensePlate: 'WS001',
            mileage: 10000,
            color: 'Silver',
        },
    });
    vehicleId = vehicle.id;
});
(0, vitest_1.afterAll)(async () => {
    await db_1.testPrisma.auditLog.deleteMany();
    await db_1.testPrisma.lineItem.deleteMany();
    await db_1.testPrisma.payment.deleteMany();
    await db_1.testPrisma.workOrder.deleteMany();
    await db_1.testPrisma.vehicle.deleteMany();
    await db_1.testPrisma.customer.deleteMany();
    await db_1.testPrisma.part.deleteMany();
    await db_1.testPrisma.service.deleteMany();
    await db_1.testPrisma.employee.deleteMany();
    await (0, db_1.teardownTestDb)();
});
// ---------------------------------------------------------------------------
// Helper: seed a work order directly in the given state
// ---------------------------------------------------------------------------
async function seedWorkOrder(opts) {
    const wo = await db_1.testPrisma.workOrder.create({
        data: {
            vehicleId,
            advisorId,
            mechanicId: opts.mechanicId ?? mechanic1Id,
            intakeDate: new Date(),
            complaint: 'Test complaint',
            status: opts.status,
            totalAmount: opts.totalAmount ?? 0,
            paidAmount: opts.paidAmount ?? 0,
        },
    });
    return wo.id;
}
// ---------------------------------------------------------------------------
// Happy-path forward transitions
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('PATCH /api/work-orders/:id/status — forward transitions', () => {
    (0, vitest_1.it)('TC-WS-01: Appointment → WorkOrder returns 200 and writes STATUS_CHANGE AuditLog', async () => {
        const woId = await seedWorkOrder({ status: 'Appointment' });
        // Clear any existing audit logs for this work order
        await db_1.testPrisma.auditLog.deleteMany({ where: { workOrderId: woId } });
        const res = await (0, supertest_1.default)(app_1.default)
            .patch(`/api/work-orders/${woId}/status`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ status: 'WorkOrder' });
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(res.body.id).toBe(woId);
        (0, vitest_1.expect)(res.body.status).toBe('WorkOrder');
        // Verify AuditLog entry was created
        const logs = await db_1.testPrisma.auditLog.findMany({
            where: { workOrderId: woId, action: 'STATUS_CHANGE' },
        });
        (0, vitest_1.expect)(logs).toHaveLength(1);
        (0, vitest_1.expect)(logs[0].fromValue).toBe('Appointment');
        (0, vitest_1.expect)(logs[0].toValue).toBe('WorkOrder');
        (0, vitest_1.expect)(logs[0].actorId).toBe(adminId);
    });
    (0, vitest_1.it)('TC-WS-02: WorkOrder → InProgress returns 200', async () => {
        const woId = await seedWorkOrder({ status: 'WorkOrder' });
        const res = await (0, supertest_1.default)(app_1.default)
            .patch(`/api/work-orders/${woId}/status`)
            .set('Authorization', `Bearer ${advisorToken}`)
            .send({ status: 'InProgress' });
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(res.body.status).toBe('InProgress');
    });
    (0, vitest_1.it)('TC-WS-15: Appointment → Cancelled with cancelReason returns 200', async () => {
        const woId = await seedWorkOrder({ status: 'Appointment' });
        const res = await (0, supertest_1.default)(app_1.default)
            .patch(`/api/work-orders/${woId}/status`)
            .set('Authorization', `Bearer ${advisorToken}`)
            .send({ status: 'Cancelled', cancelReason: 'Customer no-show' });
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(res.body.status).toBe('Cancelled');
    });
    (0, vitest_1.it)('TC-WS-16: OnHold → InProgress (resume) is a forward transition, returns 200', async () => {
        const woId = await seedWorkOrder({ status: 'OnHold' });
        const res = await (0, supertest_1.default)(app_1.default)
            .patch(`/api/work-orders/${woId}/status`)
            .set('Authorization', `Bearer ${advisorToken}`)
            .send({ status: 'InProgress' });
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(res.body.status).toBe('InProgress');
    });
});
// ---------------------------------------------------------------------------
// Guard / rejection tests
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('PATCH /api/work-orders/:id/status — guard failures (409)', () => {
    (0, vitest_1.it)('TC-WS-03: Appointment → InProgress (skip) returns 409', async () => {
        const woId = await seedWorkOrder({ status: 'Appointment' });
        const res = await (0, supertest_1.default)(app_1.default)
            .patch(`/api/work-orders/${woId}/status`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ status: 'InProgress' });
        (0, vitest_1.expect)(res.status).toBe(409);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
    });
    (0, vitest_1.it)('TC-WS-04: InProgress → Cancelled returns 409 (cancel blocked at/after InProgress)', async () => {
        const woId = await seedWorkOrder({ status: 'InProgress' });
        const res = await (0, supertest_1.default)(app_1.default)
            .patch(`/api/work-orders/${woId}/status`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ status: 'Cancelled', cancelReason: 'Trying to cancel' });
        (0, vitest_1.expect)(res.status).toBe(409);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
    });
    (0, vitest_1.it)('TC-WS-06: Ready → Paid when totalAmount != paidAmount returns 409', async () => {
        const woId = await seedWorkOrder({ status: 'Ready', totalAmount: 500, paidAmount: 400 });
        const res = await (0, supertest_1.default)(app_1.default)
            .patch(`/api/work-orders/${woId}/status`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ status: 'Paid' });
        (0, vitest_1.expect)(res.status).toBe(409);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
    });
    (0, vitest_1.it)('TC-WS-10: Closed → any transition returns 409 (terminal state)', async () => {
        const woId = await seedWorkOrder({ status: 'Closed' });
        const res = await (0, supertest_1.default)(app_1.default)
            .patch(`/api/work-orders/${woId}/status`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ status: 'Paid', reason: 'trying to reopen' });
        (0, vitest_1.expect)(res.status).toBe(409);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
        (0, vitest_1.expect)(res.body.error).toMatch(/terminal/i);
    });
});
(0, vitest_1.describe)('PATCH /api/work-orders/:id/status — guard failures (400)', () => {
    (0, vitest_1.it)('TC-WS-05: Appointment → Cancelled without cancelReason returns 400', async () => {
        const woId = await seedWorkOrder({ status: 'Appointment' });
        const res = await (0, supertest_1.default)(app_1.default)
            .patch(`/api/work-orders/${woId}/status`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ status: 'Cancelled' });
        (0, vitest_1.expect)(res.status).toBe(400);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
    });
    (0, vitest_1.it)('TC-WS-13: missing or invalid status returns 400', async () => {
        const woId = await seedWorkOrder({ status: 'Appointment' });
        // Missing status
        const res1 = await (0, supertest_1.default)(app_1.default)
            .patch(`/api/work-orders/${woId}/status`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({});
        (0, vitest_1.expect)(res1.status).toBe(400);
        (0, vitest_1.expect)(res1.body).toHaveProperty('error');
        // Invalid status value
        const res2 = await (0, supertest_1.default)(app_1.default)
            .patch(`/api/work-orders/${woId}/status`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ status: 'FakeStatus' });
        (0, vitest_1.expect)(res2.status).toBe(400);
        (0, vitest_1.expect)(res2.body).toHaveProperty('error');
    });
});
// ---------------------------------------------------------------------------
// Rollback tests
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('PATCH /api/work-orders/:id/status — rollbacks', () => {
    (0, vitest_1.it)('TC-WS-07: ADVISOR attempting a rollback (backward transition) returns 403', async () => {
        const woId = await seedWorkOrder({ status: 'InProgress' });
        const res = await (0, supertest_1.default)(app_1.default)
            .patch(`/api/work-orders/${woId}/status`)
            .set('Authorization', `Bearer ${advisorToken}`)
            .send({ status: 'WorkOrder', reason: 'advisor trying to roll back' });
        (0, vitest_1.expect)(res.status).toBe(403);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
    });
    (0, vitest_1.it)('TC-WS-08: ADMIN rollback with reason returns 200 and writes ROLLBACK AuditLog', async () => {
        const woId = await seedWorkOrder({ status: 'InProgress' });
        // Clear any existing audit logs for this work order
        await db_1.testPrisma.auditLog.deleteMany({ where: { workOrderId: woId } });
        const res = await (0, supertest_1.default)(app_1.default)
            .patch(`/api/work-orders/${woId}/status`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ status: 'WorkOrder', reason: 'Admin correction required' });
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(res.body.id).toBe(woId);
        (0, vitest_1.expect)(res.body.status).toBe('WorkOrder');
        // Verify AuditLog entry with action ROLLBACK was created
        const logs = await db_1.testPrisma.auditLog.findMany({
            where: { workOrderId: woId, action: 'ROLLBACK' },
        });
        (0, vitest_1.expect)(logs).toHaveLength(1);
        (0, vitest_1.expect)(logs[0].fromValue).toBe('InProgress');
        (0, vitest_1.expect)(logs[0].toValue).toBe('WorkOrder');
        (0, vitest_1.expect)(logs[0].actorId).toBe(adminId);
        (0, vitest_1.expect)(logs[0].reason).toBe('Admin correction required');
    });
    (0, vitest_1.it)('TC-WS-09: ADMIN rollback without reason returns 400', async () => {
        const woId = await seedWorkOrder({ status: 'InProgress' });
        const res = await (0, supertest_1.default)(app_1.default)
            .patch(`/api/work-orders/${woId}/status`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ status: 'WorkOrder' });
        (0, vitest_1.expect)(res.status).toBe(400);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
    });
});
// ---------------------------------------------------------------------------
// MECHANIC RBAC tests
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('PATCH /api/work-orders/:id/status — MECHANIC RBAC', () => {
    (0, vitest_1.it)('TC-WS-11a: MECHANIC can transition their assigned WO from WorkOrder to InProgress', async () => {
        // Create WO assigned to mechanic1
        const woId = await seedWorkOrder({ status: 'WorkOrder', mechanicId: mechanic1Id });
        const res = await (0, supertest_1.default)(app_1.default)
            .patch(`/api/work-orders/${woId}/status`)
            .set('Authorization', `Bearer ${mechanic1Token}`)
            .send({ status: 'InProgress' });
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(res.body.status).toBe('InProgress');
    });
    (0, vitest_1.it)('TC-WS-11b: MECHANIC targeting another mechanic\'s WO receives 403', async () => {
        // Create WO assigned to mechanic1 (not mechanic2)
        const woId = await seedWorkOrder({ status: 'WorkOrder', mechanicId: mechanic1Id });
        const res = await (0, supertest_1.default)(app_1.default)
            .patch(`/api/work-orders/${woId}/status`)
            .set('Authorization', `Bearer ${mechanic2Token}`)
            .send({ status: 'InProgress' });
        (0, vitest_1.expect)(res.status).toBe(403);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
    });
});
// ---------------------------------------------------------------------------
// 404 / 401 tests
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('PATCH /api/work-orders/:id/status — 404 and 401', () => {
    (0, vitest_1.it)('TC-WS-12: returns 404 for unknown work order id', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .patch('/api/work-orders/non-existent-wo-id-99/status')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ status: 'WorkOrder' });
        (0, vitest_1.expect)(res.status).toBe(404);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
    });
    (0, vitest_1.it)('TC-WS-14: returns 401 without authentication token', async () => {
        const woId = await seedWorkOrder({ status: 'Appointment' });
        const res = await (0, supertest_1.default)(app_1.default)
            .patch(`/api/work-orders/${woId}/status`)
            .send({ status: 'WorkOrder' });
        (0, vitest_1.expect)(res.status).toBe(401);
    });
});
// ---------------------------------------------------------------------------
// cancelReason persisted when WorkOrder is cancelled
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('PATCH /api/work-orders/:id/status — cancelReason stored', () => {
    (0, vitest_1.it)('TC-WS-17: cancelReason is persisted in the work order record when cancelled', async () => {
        const woId = await seedWorkOrder({ status: 'Appointment' });
        const res = await (0, supertest_1.default)(app_1.default)
            .patch(`/api/work-orders/${woId}/status`)
            .set('Authorization', `Bearer ${advisorToken}`)
            .send({ status: 'Cancelled', cancelReason: 'Customer changed their mind' });
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(res.body.status).toBe('Cancelled');
        (0, vitest_1.expect)(res.body.cancelReason).toBe('Customer changed their mind');
        // Verify persisted in DB
        const inDb = await db_1.testPrisma.workOrder.findUnique({ where: { id: woId } });
        (0, vitest_1.expect)(inDb.cancelReason).toBe('Customer changed their mind');
    });
    (0, vitest_1.it)('TC-WS-18: STATUS_CHANGE AuditLog is written when transitioning to Cancelled', async () => {
        const woId = await seedWorkOrder({ status: 'WorkOrder' });
        await db_1.testPrisma.auditLog.deleteMany({ where: { workOrderId: woId } });
        await (0, supertest_1.default)(app_1.default)
            .patch(`/api/work-orders/${woId}/status`)
            .set('Authorization', `Bearer ${advisorToken}`)
            .send({ status: 'Cancelled', cancelReason: 'No parts available' });
        const logs = await db_1.testPrisma.auditLog.findMany({
            where: { workOrderId: woId, action: 'STATUS_CHANGE' },
        });
        (0, vitest_1.expect)(logs).toHaveLength(1);
        (0, vitest_1.expect)(logs[0].fromValue).toBe('WorkOrder');
        (0, vitest_1.expect)(logs[0].toValue).toBe('Cancelled');
    });
});
// ---------------------------------------------------------------------------
// STATUS_CHANGE AuditLog when transitioning to Closed
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('PATCH /api/work-orders/:id/status — Closed AuditLog', () => {
    (0, vitest_1.it)('TC-WS-19: STATUS_CHANGE AuditLog is written when transitioning to Closed', async () => {
        const woId = await seedWorkOrder({ status: 'Paid', totalAmount: 0, paidAmount: 0 });
        await db_1.testPrisma.auditLog.deleteMany({ where: { workOrderId: woId } });
        const res = await (0, supertest_1.default)(app_1.default)
            .patch(`/api/work-orders/${woId}/status`)
            .set('Authorization', `Bearer ${advisorToken}`)
            .send({ status: 'Closed' });
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(res.body.status).toBe('Closed');
        const logs = await db_1.testPrisma.auditLog.findMany({
            where: { workOrderId: woId, action: 'STATUS_CHANGE' },
        });
        (0, vitest_1.expect)(logs).toHaveLength(1);
        (0, vitest_1.expect)(logs[0].fromValue).toBe('Paid');
        (0, vitest_1.expect)(logs[0].toValue).toBe('Closed');
        (0, vitest_1.expect)(logs[0].actorId).toBe(advisorId);
    });
});
// ---------------------------------------------------------------------------
// InProgress → OnHold → InProgress cycle in integration
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('PATCH /api/work-orders/:id/status — OnHold cycle', () => {
    (0, vitest_1.it)('TC-WS-20: InProgress → OnHold → InProgress cycle succeeds and writes two AuditLog entries', async () => {
        const woId = await seedWorkOrder({ status: 'InProgress' });
        await db_1.testPrisma.auditLog.deleteMany({ where: { workOrderId: woId } });
        // First: InProgress → OnHold
        const holdRes = await (0, supertest_1.default)(app_1.default)
            .patch(`/api/work-orders/${woId}/status`)
            .set('Authorization', `Bearer ${advisorToken}`)
            .send({ status: 'OnHold' });
        (0, vitest_1.expect)(holdRes.status).toBe(200);
        (0, vitest_1.expect)(holdRes.body.status).toBe('OnHold');
        // Second: OnHold → InProgress (resume)
        const resumeRes = await (0, supertest_1.default)(app_1.default)
            .patch(`/api/work-orders/${woId}/status`)
            .set('Authorization', `Bearer ${advisorToken}`)
            .send({ status: 'InProgress' });
        (0, vitest_1.expect)(resumeRes.status).toBe(200);
        (0, vitest_1.expect)(resumeRes.body.status).toBe('InProgress');
        // Two STATUS_CHANGE entries written
        const logs = await db_1.testPrisma.auditLog.findMany({
            where: { workOrderId: woId, action: 'STATUS_CHANGE' },
        });
        (0, vitest_1.expect)(logs).toHaveLength(2);
    });
    (0, vitest_1.it)('TC-WS-21: OnHold → Cancelled is blocked at the API level (409)', async () => {
        const woId = await seedWorkOrder({ status: 'OnHold' });
        const res = await (0, supertest_1.default)(app_1.default)
            .patch(`/api/work-orders/${woId}/status`)
            .set('Authorization', `Bearer ${advisorToken}`)
            .send({ status: 'Cancelled', cancelReason: 'OnHold cancel attempt' });
        (0, vitest_1.expect)(res.status).toBe(409);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
    });
});
// ---------------------------------------------------------------------------
// Full lifecycle happy path
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('PATCH /api/work-orders/:id/status — full lifecycle Appointment → Closed', () => {
    (0, vitest_1.it)('TC-WS-22: full lifecycle Appointment → WorkOrder → InProgress → Ready → Paid → Closed succeeds', async () => {
        const woId = await seedWorkOrder({ status: 'Appointment' });
        // Appointment → WorkOrder
        let res = await (0, supertest_1.default)(app_1.default)
            .patch(`/api/work-orders/${woId}/status`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ status: 'WorkOrder' });
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(res.body.status).toBe('WorkOrder');
        // WorkOrder → InProgress
        res = await (0, supertest_1.default)(app_1.default)
            .patch(`/api/work-orders/${woId}/status`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ status: 'InProgress' });
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(res.body.status).toBe('InProgress');
        // InProgress → Ready
        res = await (0, supertest_1.default)(app_1.default)
            .patch(`/api/work-orders/${woId}/status`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ status: 'Ready' });
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(res.body.status).toBe('Ready');
        // Ready → Paid (totalAmount == 0, paidAmount == 0 → allowed)
        res = await (0, supertest_1.default)(app_1.default)
            .patch(`/api/work-orders/${woId}/status`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ status: 'Paid' });
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(res.body.status).toBe('Paid');
        // Paid → Closed
        res = await (0, supertest_1.default)(app_1.default)
            .patch(`/api/work-orders/${woId}/status`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ status: 'Closed' });
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(res.body.status).toBe('Closed');
    });
});
