"use strict";
/**
 * Integration tests for INC-06 — Customer CRUD API.
 *
 * Tests:
 *   - POST /api/customers — creates a customer (201)
 *   - POST /api/customers — duplicate phone returns 409
 *   - POST /api/customers — missing required fields returns 400 with { error, details }
 *   - GET /api/customers — returns only non-soft-deleted customers
 *   - GET /api/customers/:id — returns a single customer with vehicles (excluding soft-deleted)
 *   - GET /api/customers/:id — returns 404 for unknown or soft-deleted customer
 *   - PATCH /api/customers/:id — updates allowed fields and returns 200
 *   - DELETE /api/customers/:id — soft-deletes; record no longer appears in list
 *   - GET /api/customers/search?q= — matches on fullName and phone
 *   - RBAC: MECHANIC cannot create/update/delete customers (403)
 */
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
// Set JWT_SECRET before any module code runs.
process.env.JWT_SECRET = 'test-jwt-secret-inc06-customers';
const vitest_1 = require("vitest");
const supertest_1 = __importDefault(require("supertest"));
const db_1 = require("../test-helpers/db");
const app_1 = __importDefault(require("../test-helpers/app"));
const jwt_1 = require("../utils/jwt");
// Tokens for different roles — created once using signToken directly (fast, no DB round-trip)
let adminToken;
let advisorToken;
let mechanicToken;
// A seeded employee ID used as the token subject
let adminEmployeeId;
// ---------------------------------------------------------------------------
// Suite setup / teardown
// ---------------------------------------------------------------------------
(0, vitest_1.beforeAll)(async () => {
    await (0, db_1.setupTestDb)();
    // Clean up any existing data
    await db_1.testPrisma.auditLog.deleteMany();
    await db_1.testPrisma.lineItem.deleteMany();
    await db_1.testPrisma.payment.deleteMany();
    await db_1.testPrisma.workOrder.deleteMany();
    await db_1.testPrisma.vehicle.deleteMany();
    await db_1.testPrisma.customer.deleteMany();
    await db_1.testPrisma.employee.deleteMany();
    // Create a minimal employee so tokens have a valid sub
    const admin = await db_1.testPrisma.employee.create({
        data: {
            fullName: 'Customer Test Admin',
            role: 'ADMIN',
            hourlyRate: 0,
            passwordHash: 'hash-not-used',
        },
    });
    adminEmployeeId = admin.id;
    adminToken = (0, jwt_1.signToken)({ sub: adminEmployeeId, role: 'ADMIN' });
    advisorToken = (0, jwt_1.signToken)({ sub: adminEmployeeId, role: 'ADVISOR' });
    mechanicToken = (0, jwt_1.signToken)({ sub: adminEmployeeId, role: 'MECHANIC' });
});
(0, vitest_1.afterAll)(async () => {
    await db_1.testPrisma.auditLog.deleteMany();
    await db_1.testPrisma.lineItem.deleteMany();
    await db_1.testPrisma.payment.deleteMany();
    await db_1.testPrisma.workOrder.deleteMany();
    await db_1.testPrisma.vehicle.deleteMany();
    await db_1.testPrisma.customer.deleteMany();
    await db_1.testPrisma.employee.deleteMany();
    await (0, db_1.teardownTestDb)();
});
// Clean up customer data between test groups to avoid state leakage
(0, vitest_1.beforeEach)(async () => {
    await db_1.testPrisma.vehicle.deleteMany();
    await db_1.testPrisma.customer.deleteMany();
});
// ---------------------------------------------------------------------------
// POST /api/customers
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('POST /api/customers', () => {
    (0, vitest_1.it)('TC-CUST-01: creates a customer and returns 201 with the new record', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .post('/api/customers')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ fullName: 'John Doe', phone: '+1-555-100-0001', email: 'john@example.com' });
        (0, vitest_1.expect)(res.status).toBe(201);
        (0, vitest_1.expect)(res.body).toHaveProperty('id');
        (0, vitest_1.expect)(res.body.fullName).toBe('John Doe');
        (0, vitest_1.expect)(res.body.phone).toBe('+1-555-100-0001');
        (0, vitest_1.expect)(res.body.email).toBe('john@example.com');
        (0, vitest_1.expect)(res.body.deletedAt).toBeNull();
    });
    (0, vitest_1.it)('TC-CUST-02: creates a customer without optional email', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .post('/api/customers')
            .set('Authorization', `Bearer ${advisorToken}`)
            .send({ fullName: 'Jane Doe', phone: '+1-555-100-0002' });
        (0, vitest_1.expect)(res.status).toBe(201);
        (0, vitest_1.expect)(res.body.email).toBeNull();
    });
    (0, vitest_1.it)('TC-CUST-03: returns 409 when phone is a duplicate', async () => {
        // Create the first customer
        await (0, supertest_1.default)(app_1.default)
            .post('/api/customers')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ fullName: 'First Customer', phone: '+1-555-DUP-0001' });
        // Attempt to create another with the same phone
        const res = await (0, supertest_1.default)(app_1.default)
            .post('/api/customers')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ fullName: 'Second Customer', phone: '+1-555-DUP-0001' });
        (0, vitest_1.expect)(res.status).toBe(409);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
    });
    (0, vitest_1.it)('TC-CUST-04: returns 400 with { error, details } when fullName is missing', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .post('/api/customers')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ phone: '+1-555-100-0003' });
        (0, vitest_1.expect)(res.status).toBe(400);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
        (0, vitest_1.expect)(res.body).toHaveProperty('details');
    });
    (0, vitest_1.it)('TC-CUST-05: returns 400 with { error, details } when phone is missing', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .post('/api/customers')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ fullName: 'No Phone' });
        (0, vitest_1.expect)(res.status).toBe(400);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
        (0, vitest_1.expect)(res.body).toHaveProperty('details');
    });
    (0, vitest_1.it)('TC-CUST-06: returns 403 when MECHANIC attempts to create a customer', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .post('/api/customers')
            .set('Authorization', `Bearer ${mechanicToken}`)
            .send({ fullName: 'Mechanic Customer', phone: '+1-555-100-0099' });
        (0, vitest_1.expect)(res.status).toBe(403);
    });
    (0, vitest_1.it)('TC-CUST-07: returns 401 when no token is provided', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .post('/api/customers')
            .send({ fullName: 'No Auth', phone: '+1-555-100-0098' });
        (0, vitest_1.expect)(res.status).toBe(401);
    });
});
// ---------------------------------------------------------------------------
// GET /api/customers
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('GET /api/customers', () => {
    (0, vitest_1.it)('TC-CUST-08: returns all non-soft-deleted customers', async () => {
        // Create two customers
        await db_1.testPrisma.customer.create({ data: { fullName: 'Alice', phone: '+1-555-200-0001' } });
        await db_1.testPrisma.customer.create({ data: { fullName: 'Bob', phone: '+1-555-200-0002' } });
        // Create one soft-deleted customer
        await db_1.testPrisma.customer.create({
            data: { fullName: 'Deleted', phone: '+1-555-200-0003', deletedAt: new Date() },
        });
        const res = await (0, supertest_1.default)(app_1.default)
            .get('/api/customers')
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(Array.isArray(res.body)).toBe(true);
        // Should have exactly 2 active customers
        (0, vitest_1.expect)(res.body).toHaveLength(2);
        const names = res.body.map((c) => c.fullName);
        (0, vitest_1.expect)(names).toContain('Alice');
        (0, vitest_1.expect)(names).toContain('Bob');
        (0, vitest_1.expect)(names).not.toContain('Deleted');
    });
    (0, vitest_1.it)('TC-CUST-09: returns empty array when no customers exist', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .get('/api/customers')
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(res.body).toEqual([]);
    });
});
// ---------------------------------------------------------------------------
// GET /api/customers/:id
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('GET /api/customers/:id', () => {
    (0, vitest_1.it)('TC-CUST-10: returns customer with non-soft-deleted vehicles', async () => {
        const customer = await db_1.testPrisma.customer.create({
            data: { fullName: 'Vehicle Owner', phone: '+1-555-300-0001' },
        });
        // Active vehicle
        await db_1.testPrisma.vehicle.create({
            data: {
                customerId: customer.id,
                make: 'Toyota',
                model: 'Camry',
                year: 2020,
                vin: 'VIN-ACTIVE-001',
                licensePlate: 'ACTIVE01',
                mileage: 10000,
                color: 'Blue',
            },
        });
        // Soft-deleted vehicle
        await db_1.testPrisma.vehicle.create({
            data: {
                customerId: customer.id,
                make: 'Honda',
                model: 'Civic',
                year: 2019,
                vin: 'VIN-DELETED-001',
                licensePlate: 'DELETED01',
                mileage: 20000,
                color: 'Red',
                deletedAt: new Date(),
            },
        });
        const res = await (0, supertest_1.default)(app_1.default)
            .get(`/api/customers/${customer.id}`)
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(res.body.id).toBe(customer.id);
        (0, vitest_1.expect)(res.body.fullName).toBe('Vehicle Owner');
        (0, vitest_1.expect)(Array.isArray(res.body.vehicles)).toBe(true);
        (0, vitest_1.expect)(res.body.vehicles).toHaveLength(1);
        (0, vitest_1.expect)(res.body.vehicles[0].vin).toBe('VIN-ACTIVE-001');
    });
    (0, vitest_1.it)('TC-CUST-11: returns 404 for a non-existent customer ID', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .get('/api/customers/non-existent-id')
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(res.status).toBe(404);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
    });
    (0, vitest_1.it)('TC-CUST-12: returns 404 for a soft-deleted customer', async () => {
        const customer = await db_1.testPrisma.customer.create({
            data: { fullName: 'Deleted Customer', phone: '+1-555-300-0002', deletedAt: new Date() },
        });
        const res = await (0, supertest_1.default)(app_1.default)
            .get(`/api/customers/${customer.id}`)
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(res.status).toBe(404);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
    });
});
// ---------------------------------------------------------------------------
// PATCH /api/customers/:id
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('PATCH /api/customers/:id', () => {
    (0, vitest_1.it)('TC-CUST-13: updates fullName and returns 200', async () => {
        const customer = await db_1.testPrisma.customer.create({
            data: { fullName: 'Old Name', phone: '+1-555-400-0001' },
        });
        const res = await (0, supertest_1.default)(app_1.default)
            .patch(`/api/customers/${customer.id}`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ fullName: 'New Name' });
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(res.body.fullName).toBe('New Name');
        (0, vitest_1.expect)(res.body.id).toBe(customer.id);
    });
    (0, vitest_1.it)('TC-CUST-14: updates phone and returns 200', async () => {
        const customer = await db_1.testPrisma.customer.create({
            data: { fullName: 'Phone Update', phone: '+1-555-400-0002' },
        });
        const res = await (0, supertest_1.default)(app_1.default)
            .patch(`/api/customers/${customer.id}`)
            .set('Authorization', `Bearer ${advisorToken}`)
            .send({ phone: '+1-555-400-9999' });
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(res.body.phone).toBe('+1-555-400-9999');
    });
    (0, vitest_1.it)('TC-CUST-15: returns 404 when customer does not exist', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .patch('/api/customers/non-existent-id')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ fullName: 'Ghost' });
        (0, vitest_1.expect)(res.status).toBe(404);
    });
    (0, vitest_1.it)('TC-CUST-16: returns 403 when MECHANIC attempts to update', async () => {
        const customer = await db_1.testPrisma.customer.create({
            data: { fullName: 'Protected', phone: '+1-555-400-0003' },
        });
        const res = await (0, supertest_1.default)(app_1.default)
            .patch(`/api/customers/${customer.id}`)
            .set('Authorization', `Bearer ${mechanicToken}`)
            .send({ fullName: 'Hacked' });
        (0, vitest_1.expect)(res.status).toBe(403);
    });
    (0, vitest_1.it)('TC-CUST-17: returns 400 when no updatable fields are provided', async () => {
        const customer = await db_1.testPrisma.customer.create({
            data: { fullName: 'No Update', phone: '+1-555-400-0004' },
        });
        const res = await (0, supertest_1.default)(app_1.default)
            .patch(`/api/customers/${customer.id}`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({});
        (0, vitest_1.expect)(res.status).toBe(400);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
        (0, vitest_1.expect)(res.body).toHaveProperty('details');
    });
});
// ---------------------------------------------------------------------------
// DELETE /api/customers/:id
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('DELETE /api/customers/:id', () => {
    (0, vitest_1.it)('TC-CUST-18: soft-deletes customer and returns 200; no longer in GET list', async () => {
        const customer = await db_1.testPrisma.customer.create({
            data: { fullName: 'To Be Deleted', phone: '+1-555-500-0001' },
        });
        const deleteRes = await (0, supertest_1.default)(app_1.default)
            .delete(`/api/customers/${customer.id}`)
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(deleteRes.status).toBe(200);
        // Verify the deletedAt was set (not a hard delete)
        const inDb = await db_1.testPrisma.customer.findUnique({ where: { id: customer.id } });
        (0, vitest_1.expect)(inDb).not.toBeNull();
        (0, vitest_1.expect)(inDb.deletedAt).not.toBeNull();
        // Verify not in list
        const listRes = await (0, supertest_1.default)(app_1.default)
            .get('/api/customers')
            .set('Authorization', `Bearer ${adminToken}`);
        const ids = listRes.body.map((c) => c.id);
        (0, vitest_1.expect)(ids).not.toContain(customer.id);
    });
    (0, vitest_1.it)('TC-CUST-19: returns 404 when trying to delete a non-existent customer', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .delete('/api/customers/non-existent-id')
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(res.status).toBe(404);
    });
    (0, vitest_1.it)('TC-CUST-20: returns 403 when MECHANIC attempts to delete', async () => {
        const customer = await db_1.testPrisma.customer.create({
            data: { fullName: 'Protected Delete', phone: '+1-555-500-0002' },
        });
        const res = await (0, supertest_1.default)(app_1.default)
            .delete(`/api/customers/${customer.id}`)
            .set('Authorization', `Bearer ${mechanicToken}`);
        (0, vitest_1.expect)(res.status).toBe(403);
    });
});
// ---------------------------------------------------------------------------
// GET /api/customers/search?q=
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('GET /api/customers/search', () => {
    (0, vitest_1.it)('TC-CUST-21: matches customers by fullName (case-insensitive)', async () => {
        // 'john' is a substring of 'John Smith' (case-insensitive via SQLite LIKE)
        await db_1.testPrisma.customer.create({ data: { fullName: 'John Smith', phone: '+1-555-600-0001' } });
        await db_1.testPrisma.customer.create({ data: { fullName: 'Sarah Connor', phone: '+1-555-600-0002' } });
        const res = await (0, supertest_1.default)(app_1.default)
            .get('/api/customers/search?q=john')
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(Array.isArray(res.body)).toBe(true);
        (0, vitest_1.expect)(res.body).toHaveLength(1);
        (0, vitest_1.expect)(res.body[0].fullName).toBe('John Smith');
    });
    (0, vitest_1.it)('TC-CUST-22: matches customers by phone', async () => {
        await db_1.testPrisma.customer.create({ data: { fullName: 'Phone Match', phone: '+1-555-600-0003' } });
        await db_1.testPrisma.customer.create({ data: { fullName: 'No Match', phone: '+9-999-999-9999' } });
        const res = await (0, supertest_1.default)(app_1.default)
            .get('/api/customers/search?q=600-0003')
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(Array.isArray(res.body)).toBe(true);
        (0, vitest_1.expect)(res.body).toHaveLength(1);
        (0, vitest_1.expect)(res.body[0].fullName).toBe('Phone Match');
    });
    (0, vitest_1.it)('TC-CUST-23: excludes soft-deleted customers from search results', async () => {
        await db_1.testPrisma.customer.create({
            data: { fullName: 'Soft Deleted Match', phone: '+1-555-600-0004', deletedAt: new Date() },
        });
        const res = await (0, supertest_1.default)(app_1.default)
            .get('/api/customers/search?q=Soft Deleted')
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(res.body).toHaveLength(0);
    });
    (0, vitest_1.it)('TC-CUST-24: returns 400 when q parameter is missing', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .get('/api/customers/search')
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(res.status).toBe(400);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
        (0, vitest_1.expect)(res.body).toHaveProperty('details');
    });
    (0, vitest_1.it)('TC-CUST-25: returns 400 when q parameter is empty', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .get('/api/customers/search?q=')
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(res.status).toBe(400);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
    });
});
// ---------------------------------------------------------------------------
// Soft-delete — historical WorkOrder records preserved
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('soft-delete — historical WorkOrder records preserved', () => {
    // Work orders reference vehicles which are deleted by the outer beforeEach.
    // Clean up work orders after each test so the FK constraint is not violated.
    (0, vitest_1.afterEach)(async () => {
        await db_1.testPrisma.workOrder.deleteMany();
    });
    (0, vitest_1.it)('TC-CUST-26: soft-deleting a customer does NOT remove their WorkOrder records', async () => {
        // Create a fresh customer and vehicle
        const customer = await db_1.testPrisma.customer.create({
            data: { fullName: 'Historical Customer', phone: '+1-555-700-0001' },
        });
        const employee = await db_1.testPrisma.employee.findFirst();
        const vehicle = await db_1.testPrisma.vehicle.create({
            data: {
                customerId: customer.id,
                make: 'Toyota',
                model: 'Yaris',
                year: 2021,
                vin: 'VIN-HIST-CUST-001',
                licensePlate: 'HC001',
                mileage: 5000,
                color: 'White',
            },
        });
        // Create a work order for the vehicle
        const wo = await db_1.testPrisma.workOrder.create({
            data: {
                vehicleId: vehicle.id,
                advisorId: employee.id,
                intakeDate: new Date('2026-01-01T09:00:00Z'),
                complaint: 'Historical record',
                status: 'Closed',
                totalAmount: 100,
                paidAmount: 100,
            },
        });
        // Soft-delete the customer
        const deleteRes = await (0, supertest_1.default)(app_1.default)
            .delete(`/api/customers/${customer.id}`)
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(deleteRes.status).toBe(200);
        // WorkOrder must still exist in the DB (not hard-deleted)
        const woInDb = await db_1.testPrisma.workOrder.findUnique({ where: { id: wo.id } });
        (0, vitest_1.expect)(woInDb).not.toBeNull();
        (0, vitest_1.expect)(woInDb.id).toBe(wo.id);
        // WorkOrder is still accessible via GET /api/work-orders/:id
        const getRes = await (0, supertest_1.default)(app_1.default)
            .get(`/api/work-orders/${wo.id}`)
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(getRes.status).toBe(200);
        (0, vitest_1.expect)(getRes.body.id).toBe(wo.id);
    });
    (0, vitest_1.it)('TC-CUST-27: phone number of a soft-deleted customer can be searched but customer is excluded from results', async () => {
        // Create a customer and soft-delete them
        const customer = await db_1.testPrisma.customer.create({
            data: { fullName: 'Deleted Phone Customer', phone: '+1-555-700-0002' },
        });
        await db_1.testPrisma.customer.update({
            where: { id: customer.id },
            data: { deletedAt: new Date() },
        });
        // Search by their phone — should return 0 results (excluded)
        const res = await (0, supertest_1.default)(app_1.default)
            .get('/api/customers/search?q=555-700-0002')
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(res.body).toHaveLength(0);
    });
});
