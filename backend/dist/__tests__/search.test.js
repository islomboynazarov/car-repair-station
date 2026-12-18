"use strict";
/**
 * Integration tests for INC-11 — Global Search API & Audit Log endpoint.
 *
 * TC-SRCH-01: GET /api/search?q=<name> returns customers matching fullName
 * TC-SRCH-02: GET /api/search?q=<phone> returns customers matching phone
 * TC-SRCH-03: GET /api/search?q=<vin> returns vehicles matching VIN
 * TC-SRCH-04: GET /api/search?q=<plate> returns vehicles matching licensePlate
 * TC-SRCH-05: GET /api/search?q= (empty) returns 400
 * TC-SRCH-05b: GET /api/search (missing q) returns 400
 * TC-SRCH-06: Soft-deleted customers are excluded from search results
 * TC-SRCH-07: Soft-deleted vehicles are excluded from search results
 * TC-SRCH-08: Response shape is { customers: [...], vehicles: [...] }
 * TC-SRCH-09: Returns 401 without authentication token
 * TC-SRCH-10: GET /api/work-orders/:id/audit-log returns entries ascending by createdAt
 * TC-SRCH-11: GET /api/work-orders/:id/audit-log returns 404 for non-existent work order
 * TC-SRCH-12: GET /api/work-orders/:id/audit-log returns 401 without token
 */
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
process.env.JWT_SECRET = 'test-jwt-secret-inc11-srch';
const vitest_1 = require("vitest");
const supertest_1 = __importDefault(require("supertest"));
const db_1 = require("../test-helpers/db");
const app_1 = __importDefault(require("../test-helpers/app"));
const password_1 = require("../utils/password");
const jwt_1 = require("../utils/jwt");
// Token / ID holders
let adminToken;
let advisorId;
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
    // Employees
    const adminHash = await (0, password_1.hashPassword)('AdminPass123!');
    const admin = await db_1.testPrisma.employee.create({
        data: { fullName: 'SRCH Test Admin', role: 'ADMIN', hourlyRate: 0, passwordHash: adminHash },
    });
    adminToken = (0, jwt_1.signToken)({ sub: admin.id, role: 'ADMIN' });
    const advisorHash = await (0, password_1.hashPassword)('AdvPass456!');
    const advisor = await db_1.testPrisma.employee.create({
        data: { fullName: 'SRCH Test Advisor', role: 'ADVISOR', hourlyRate: 25, passwordHash: advisorHash },
    });
    advisorId = advisor.id;
    // Customers — various names/phones for search testing
    await db_1.testPrisma.customer.create({
        data: { fullName: 'John Smith', phone: '+1-555-100-0001' },
    });
    await db_1.testPrisma.customer.create({
        data: { fullName: 'Jane Doe', phone: '+1-555-100-0002' },
    });
    await db_1.testPrisma.customer.create({
        data: { fullName: 'Bob Johnson', phone: '+1-555-200-0003' },
    });
    // Soft-deleted customer that would otherwise match "Johnny"
    await db_1.testPrisma.customer.create({
        data: { fullName: 'Johnny Deleted', phone: '+1-555-100-9999', deletedAt: new Date() },
    });
    // A customer used as vehicle owner
    const owner = await db_1.testPrisma.customer.create({
        data: { fullName: 'Alice Brown', phone: '+1-555-300-0001' },
    });
    // Vehicles for VIN/plate search testing
    const vehicle = await db_1.testPrisma.vehicle.create({
        data: {
            customerId: owner.id,
            make: 'Toyota',
            model: 'Corolla',
            year: 2019,
            vin: 'SRCHVIN123456',
            licensePlate: 'SRCH-ABC-001',
            mileage: 20000,
            color: 'Red',
        },
    });
    vehicleId = vehicle.id;
    await db_1.testPrisma.vehicle.create({
        data: {
            customerId: owner.id,
            make: 'Honda',
            model: 'Accord',
            year: 2020,
            vin: 'SRCHVIN789012',
            licensePlate: 'SRCH-XYZ-002',
            mileage: 15000,
            color: 'Blue',
        },
    });
    // Soft-deleted vehicle that would otherwise match SRCHVIN-DEL
    await db_1.testPrisma.vehicle.create({
        data: {
            customerId: owner.id,
            make: 'Ford',
            model: 'Focus',
            year: 2018,
            vin: 'SRCHVIN-DEL-001',
            licensePlate: 'DELETED-001',
            mileage: 50000,
            color: 'Green',
            deletedAt: new Date(),
        },
    });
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
// TC-SRCH-01: Search by fullName
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('GET /api/search — customer fullName match', () => {
    (0, vitest_1.it)('TC-SRCH-01: returns customers whose fullName contains the query', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .get('/api/search?q=John')
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(res.body).toHaveProperty('customers');
        (0, vitest_1.expect)(Array.isArray(res.body.customers)).toBe(true);
        const names = res.body.customers.map((c) => c.fullName);
        // 'John Smith' and 'Bob Johnson' both contain 'John'; case-insensitive
        (0, vitest_1.expect)(names).toContain('John Smith');
        (0, vitest_1.expect)(names).toContain('Bob Johnson');
    });
});
// ---------------------------------------------------------------------------
// TC-SRCH-02: Search by phone
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('GET /api/search — customer phone match', () => {
    (0, vitest_1.it)('TC-SRCH-02: returns customers whose phone contains the query', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .get('/api/search?q=555-100')
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(Array.isArray(res.body.customers)).toBe(true);
        const phones = res.body.customers.map((c) => c.phone);
        (0, vitest_1.expect)(phones.some((p) => p.includes('555-100-0001'))).toBe(true); // John Smith
        (0, vitest_1.expect)(phones.some((p) => p.includes('555-100-0002'))).toBe(true); // Jane Doe
    });
});
// ---------------------------------------------------------------------------
// TC-SRCH-03: Search by VIN
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('GET /api/search — vehicle VIN match', () => {
    (0, vitest_1.it)('TC-SRCH-03: returns vehicles whose VIN contains the query', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .get('/api/search?q=SRCHVIN123')
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(Array.isArray(res.body.vehicles)).toBe(true);
        (0, vitest_1.expect)(res.body.vehicles).toHaveLength(1);
        (0, vitest_1.expect)(res.body.vehicles[0].vin).toBe('SRCHVIN123456');
    });
});
// ---------------------------------------------------------------------------
// TC-SRCH-04: Search by licensePlate
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('GET /api/search — vehicle licensePlate match', () => {
    (0, vitest_1.it)('TC-SRCH-04: returns vehicles whose licensePlate contains the query', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .get('/api/search?q=SRCH-ABC')
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(Array.isArray(res.body.vehicles)).toBe(true);
        (0, vitest_1.expect)(res.body.vehicles).toHaveLength(1);
        (0, vitest_1.expect)(res.body.vehicles[0].licensePlate).toBe('SRCH-ABC-001');
    });
});
// ---------------------------------------------------------------------------
// TC-SRCH-05: Empty / missing query returns 400
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('GET /api/search — empty/missing query', () => {
    (0, vitest_1.it)('TC-SRCH-05: empty q returns 400', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .get('/api/search?q=')
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(res.status).toBe(400);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
    });
    (0, vitest_1.it)('TC-SRCH-05b: missing q parameter returns 400', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .get('/api/search')
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(res.status).toBe(400);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
    });
});
// ---------------------------------------------------------------------------
// TC-SRCH-06: Soft-deleted customers excluded
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('GET /api/search — soft-deleted customers excluded', () => {
    (0, vitest_1.it)('TC-SRCH-06: soft-deleted customer does not appear in search results', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .get('/api/search?q=Johnny')
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(res.status).toBe(200);
        const names = res.body.customers.map((c) => c.fullName);
        (0, vitest_1.expect)(names).not.toContain('Johnny Deleted');
    });
});
// ---------------------------------------------------------------------------
// TC-SRCH-07: Soft-deleted vehicles excluded
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('GET /api/search — soft-deleted vehicles excluded', () => {
    (0, vitest_1.it)('TC-SRCH-07: soft-deleted vehicle does not appear in search results', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .get('/api/search?q=SRCHVIN-DEL')
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(res.status).toBe(200);
        const vins = res.body.vehicles.map((v) => v.vin);
        (0, vitest_1.expect)(vins).not.toContain('SRCHVIN-DEL-001');
    });
});
// ---------------------------------------------------------------------------
// TC-SRCH-08: Response shape
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('GET /api/search — response shape', () => {
    (0, vitest_1.it)('TC-SRCH-08: response has { customers: [...], vehicles: [...] }', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .get('/api/search?q=SRCH')
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(res.body).toHaveProperty('customers');
        (0, vitest_1.expect)(res.body).toHaveProperty('vehicles');
        (0, vitest_1.expect)(Array.isArray(res.body.customers)).toBe(true);
        (0, vitest_1.expect)(Array.isArray(res.body.vehicles)).toBe(true);
    });
});
// ---------------------------------------------------------------------------
// TC-SRCH-09: 401 without token
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('GET /api/search — authentication', () => {
    (0, vitest_1.it)('TC-SRCH-09: returns 401 without an authentication token', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .get('/api/search?q=john');
        (0, vitest_1.expect)(res.status).toBe(401);
    });
});
// ---------------------------------------------------------------------------
// TC-SRCH-10, 11, 12: Audit Log endpoint
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('GET /api/work-orders/:id/audit-log', () => {
    (0, vitest_1.it)('TC-SRCH-10: returns audit log entries in ascending createdAt order', async () => {
        // Create a work order directly in the DB
        const wo = await db_1.testPrisma.workOrder.create({
            data: {
                vehicleId,
                advisorId,
                intakeDate: new Date(),
                complaint: 'Audit log ordering test',
                status: 'Appointment',
                totalAmount: 0,
                paidAmount: 0,
            },
        });
        // Insert three AuditLog rows with explicit out-of-sequence timestamps
        const t1 = new Date('2025-01-01T10:00:00.000Z');
        const t2 = new Date('2025-01-01T11:00:00.000Z');
        const t3 = new Date('2025-01-01T12:00:00.000Z');
        // Intentionally insert t2, t3, t1 to verify the endpoint sorts correctly
        await db_1.testPrisma.auditLog.create({
            data: {
                workOrderId: wo.id,
                actorId: advisorId,
                action: 'STATUS_CHANGE',
                fromValue: 'Appointment',
                toValue: 'WorkOrder',
                createdAt: t2,
            },
        });
        await db_1.testPrisma.auditLog.create({
            data: {
                workOrderId: wo.id,
                actorId: advisorId,
                action: 'STATUS_CHANGE',
                fromValue: 'WorkOrder',
                toValue: 'InProgress',
                createdAt: t3,
            },
        });
        await db_1.testPrisma.auditLog.create({
            data: {
                workOrderId: wo.id,
                actorId: advisorId,
                action: 'AMOUNT_CHANGE',
                fromValue: '0',
                toValue: '100',
                createdAt: t1,
            },
        });
        const res = await (0, supertest_1.default)(app_1.default)
            .get(`/api/work-orders/${wo.id}/audit-log`)
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(Array.isArray(res.body)).toBe(true);
        (0, vitest_1.expect)(res.body).toHaveLength(3);
        // Verify ascending order
        const times = res.body.map((e) => new Date(e.createdAt).getTime());
        (0, vitest_1.expect)(times[0]).toBeLessThan(times[1]);
        (0, vitest_1.expect)(times[1]).toBeLessThan(times[2]);
        // t1 is earliest — AMOUNT_CHANGE
        (0, vitest_1.expect)(res.body[0].action).toBe('AMOUNT_CHANGE');
        // t2 — Appointment → WorkOrder
        (0, vitest_1.expect)(res.body[1].action).toBe('STATUS_CHANGE');
        (0, vitest_1.expect)(res.body[1].fromValue).toBe('Appointment');
        // t3 — WorkOrder → InProgress
        (0, vitest_1.expect)(res.body[2].action).toBe('STATUS_CHANGE');
        (0, vitest_1.expect)(res.body[2].fromValue).toBe('WorkOrder');
    });
    (0, vitest_1.it)('TC-SRCH-11: returns 404 for a non-existent work order ID', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .get('/api/work-orders/non-existent-wo-audit-id/audit-log')
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(res.status).toBe(404);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
    });
    (0, vitest_1.it)('TC-SRCH-12: returns 401 without an authentication token', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .get(`/api/work-orders/${vehicleId}/audit-log`);
        (0, vitest_1.expect)(res.status).toBe(401);
    });
});
