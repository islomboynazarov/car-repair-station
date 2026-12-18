"use strict";
/**
 * Integration tests for INC-05 — Auth Middleware & RBAC.
 *
 * Tests:
 *   - POST /api/auth/login — happy path (200 + JWT)
 *   - POST /api/auth/login — wrong password (401)
 *   - POST /api/auth/login — missing body fields (400)
 *   - Protected route with no token (401)
 *   - Protected ADMIN route with MECHANIC token (403)
 *   - Protected ADMIN route with ADMIN token (200)
 *   - requireAssignedMechanic — mechanic accessing their own work order (200)
 *   - requireAssignedMechanic — mechanic accessing another's work order (403)
 *   - requireAssignedMechanic — non-mechanic (ADMIN) passes through (200)
 */
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
// Set JWT_SECRET before any module code runs (required by jwt.ts).
process.env.JWT_SECRET = 'test-jwt-secret-inc05';
const vitest_1 = require("vitest");
const supertest_1 = __importDefault(require("supertest"));
const express_1 = __importDefault(require("express"));
const db_1 = require("../test-helpers/db");
const app_1 = __importDefault(require("../test-helpers/app"));
const password_1 = require("../utils/password");
const jwt_1 = require("../utils/jwt");
const authenticate_1 = require("../middleware/authenticate");
const requireAssignedMechanic_1 = require("../middleware/requireAssignedMechanic");
// IDs of seeded test employees
let adminEmployeeId;
let mechanicEmployeeId;
let otherMechanicId;
// IDs of test work orders
let assignedWorkOrderId; // assigned to mechanicEmployeeId
let unassignedWorkOrderId; // assigned to otherMechanicId
// Known credentials used in tests
const ADMIN_FULL_NAME = 'Auth Test Admin';
const ADMIN_PASSWORD = 'AdminPass123!';
const MECHANIC_FULL_NAME = 'Auth Test Mechanic';
const MECHANIC_PASSWORD = 'MechPass456!';
const OTHER_MECHANIC_FULL_NAME = 'Other Mechanic';
const OTHER_MECHANIC_PASSWORD = 'OtherPass789!';
// ---------------------------------------------------------------------------
// Suite setup / teardown
// ---------------------------------------------------------------------------
(0, vitest_1.beforeAll)(async () => {
    await (0, db_1.setupTestDb)();
    // Clean up any leftover data from previous test runs
    await db_1.testPrisma.auditLog.deleteMany();
    await db_1.testPrisma.lineItem.deleteMany();
    await db_1.testPrisma.payment.deleteMany();
    await db_1.testPrisma.workOrder.deleteMany();
    await db_1.testPrisma.vehicle.deleteMany();
    await db_1.testPrisma.customer.deleteMany();
    await db_1.testPrisma.employee.deleteMany();
    // Seed employees with known passwords
    const adminHash = await (0, password_1.hashPassword)(ADMIN_PASSWORD);
    const admin = await db_1.testPrisma.employee.create({
        data: {
            fullName: ADMIN_FULL_NAME,
            role: 'ADMIN',
            hourlyRate: 0,
            passwordHash: adminHash,
        },
    });
    adminEmployeeId = admin.id;
    const mechanicHash = await (0, password_1.hashPassword)(MECHANIC_PASSWORD);
    const mechanic = await db_1.testPrisma.employee.create({
        data: {
            fullName: MECHANIC_FULL_NAME,
            role: 'MECHANIC',
            hourlyRate: 20,
            passwordHash: mechanicHash,
        },
    });
    mechanicEmployeeId = mechanic.id;
    const otherMechanicHash = await (0, password_1.hashPassword)(OTHER_MECHANIC_PASSWORD);
    const otherMechanic = await db_1.testPrisma.employee.create({
        data: {
            fullName: OTHER_MECHANIC_FULL_NAME,
            role: 'MECHANIC',
            hourlyRate: 22,
            passwordHash: otherMechanicHash,
        },
    });
    otherMechanicId = otherMechanic.id;
    // Seed a customer and vehicle required for work orders (FK constraints)
    const customer = await db_1.testPrisma.customer.create({
        data: {
            fullName: 'Auth Test Customer',
            phone: '+1-555-AUTH-0001',
        },
    });
    const vehicle = await db_1.testPrisma.vehicle.create({
        data: {
            customerId: customer.id,
            make: 'Toyota',
            model: 'Corolla',
            year: 2021,
            vin: 'AUTH-TEST-VIN-00001',
            licensePlate: 'AUTH001',
            mileage: 10000,
            color: 'Blue',
        },
    });
    // Work order assigned to our test mechanic
    const assignedWorkOrder = await db_1.testPrisma.workOrder.create({
        data: {
            vehicleId: vehicle.id,
            advisorId: adminEmployeeId,
            mechanicId: mechanicEmployeeId,
            intakeDate: new Date('2026-12-18T09:00:00Z'),
            complaint: 'Noise from engine',
            status: 'WorkOrder',
        },
    });
    assignedWorkOrderId = assignedWorkOrder.id;
    // Work order assigned to a different mechanic
    const unassignedWorkOrder = await db_1.testPrisma.workOrder.create({
        data: {
            vehicleId: vehicle.id,
            advisorId: adminEmployeeId,
            mechanicId: otherMechanicId,
            intakeDate: new Date('2026-12-18T10:00:00Z'),
            complaint: 'Oil leak',
            status: 'WorkOrder',
        },
    });
    unassignedWorkOrderId = unassignedWorkOrder.id;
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
// ---------------------------------------------------------------------------
// Login endpoint
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('POST /api/auth/login', () => {
    (0, vitest_1.it)('TC-AUTH-01: returns 200 and a JWT token for valid ADMIN credentials', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .post('/api/auth/login')
            .send({ fullName: ADMIN_FULL_NAME, password: ADMIN_PASSWORD });
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(res.body).toHaveProperty('token');
        (0, vitest_1.expect)(typeof res.body.token).toBe('string');
        (0, vitest_1.expect)(res.body.token.length).toBeGreaterThan(10);
    });
    (0, vitest_1.it)('TC-AUTH-02: returns 200 and a JWT token for valid MECHANIC credentials', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .post('/api/auth/login')
            .send({ fullName: MECHANIC_FULL_NAME, password: MECHANIC_PASSWORD });
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(res.body).toHaveProperty('token');
        (0, vitest_1.expect)(typeof res.body.token).toBe('string');
    });
    (0, vitest_1.it)('TC-AUTH-03: returns 401 for wrong password', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .post('/api/auth/login')
            .send({ fullName: ADMIN_FULL_NAME, password: 'WrongPassword!' });
        (0, vitest_1.expect)(res.status).toBe(401);
        (0, vitest_1.expect)(res.body).toHaveProperty('error', 'Invalid credentials');
    });
    (0, vitest_1.it)('TC-AUTH-04: returns 401 for unknown fullName', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .post('/api/auth/login')
            .send({ fullName: 'Nobody Here', password: 'SomePass123' });
        (0, vitest_1.expect)(res.status).toBe(401);
        (0, vitest_1.expect)(res.body).toHaveProperty('error', 'Invalid credentials');
    });
    (0, vitest_1.it)('TC-AUTH-05: returns 400 when fullName is missing', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .post('/api/auth/login')
            .send({ password: 'SomePass123' });
        (0, vitest_1.expect)(res.status).toBe(400);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
    });
    (0, vitest_1.it)('TC-AUTH-06: returns 400 when password is missing', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .post('/api/auth/login')
            .send({ fullName: ADMIN_FULL_NAME });
        (0, vitest_1.expect)(res.status).toBe(400);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
    });
});
// ---------------------------------------------------------------------------
// authenticate middleware — via /api/ping (protected ADMIN-only route)
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('authenticate middleware via GET /api/ping', () => {
    (0, vitest_1.it)('TC-AUTH-07: returns 401 when no Authorization header is provided', async () => {
        const res = await (0, supertest_1.default)(app_1.default).get('/api/ping');
        (0, vitest_1.expect)(res.status).toBe(401);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
    });
    (0, vitest_1.it)('TC-AUTH-08: returns 401 when token is malformed', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .get('/api/ping')
            .set('Authorization', 'Bearer not-a-valid-jwt');
        (0, vitest_1.expect)(res.status).toBe(401);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
    });
    (0, vitest_1.it)('TC-AUTH-09: returns 200 for a valid ADMIN token', async () => {
        const token = (0, jwt_1.signToken)({ sub: adminEmployeeId, role: 'ADMIN' });
        const res = await (0, supertest_1.default)(app_1.default)
            .get('/api/ping')
            .set('Authorization', `Bearer ${token}`);
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(res.body).toHaveProperty('pong', true);
    });
});
// ---------------------------------------------------------------------------
// requireRole middleware — via /api/ping (ADMIN-only)
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('requireRole middleware via GET /api/ping', () => {
    (0, vitest_1.it)('TC-AUTH-10: returns 403 when a MECHANIC token is used on an ADMIN-only route', async () => {
        const token = (0, jwt_1.signToken)({ sub: mechanicEmployeeId, role: 'MECHANIC' });
        const res = await (0, supertest_1.default)(app_1.default)
            .get('/api/ping')
            .set('Authorization', `Bearer ${token}`);
        (0, vitest_1.expect)(res.status).toBe(403);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
    });
    (0, vitest_1.it)('TC-AUTH-11: returns 403 when an ADVISOR token is used on an ADMIN-only route', async () => {
        const token = (0, jwt_1.signToken)({ sub: 'some-advisor-id', role: 'ADVISOR' });
        const res = await (0, supertest_1.default)(app_1.default)
            .get('/api/ping')
            .set('Authorization', `Bearer ${token}`);
        (0, vitest_1.expect)(res.status).toBe(403);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
    });
});
// ---------------------------------------------------------------------------
// requireAssignedMechanic middleware
// ---------------------------------------------------------------------------
/**
 * Creates a minimal Express app with a PATCH /:id route protected by
 * authenticate + requireAssignedMechanic, used exclusively for these tests.
 */
function createMechanicTestApp() {
    const testApp = (0, express_1.default)();
    testApp.use(express_1.default.json());
    testApp.patch('/work-orders/:id', authenticate_1.authenticate, (0, requireAssignedMechanic_1.requireAssignedMechanic)(db_1.testPrisma), (_req, res) => {
        res.json({ success: true });
    });
    return testApp;
}
(0, vitest_1.describe)('requireAssignedMechanic middleware', () => {
    let mechanicTestApp;
    (0, vitest_1.beforeAll)(() => {
        mechanicTestApp = createMechanicTestApp();
    });
    (0, vitest_1.it)('TC-AUTH-12: allows a mechanic to modify their own assigned work order', async () => {
        const token = (0, jwt_1.signToken)({ sub: mechanicEmployeeId, role: 'MECHANIC' });
        const res = await (0, supertest_1.default)(mechanicTestApp)
            .patch(`/work-orders/${assignedWorkOrderId}`)
            .set('Authorization', `Bearer ${token}`)
            .send({});
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(res.body).toHaveProperty('success', true);
    });
    (0, vitest_1.it)('TC-AUTH-13: returns 403 when a mechanic tries to modify a work order assigned to a different mechanic', async () => {
        const token = (0, jwt_1.signToken)({ sub: mechanicEmployeeId, role: 'MECHANIC' });
        const res = await (0, supertest_1.default)(mechanicTestApp)
            .patch(`/work-orders/${unassignedWorkOrderId}`)
            .set('Authorization', `Bearer ${token}`)
            .send({});
        (0, vitest_1.expect)(res.status).toBe(403);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
    });
    (0, vitest_1.it)('TC-AUTH-14: allows an ADMIN to modify any work order (bypasses mechanic check)', async () => {
        const token = (0, jwt_1.signToken)({ sub: adminEmployeeId, role: 'ADMIN' });
        const res = await (0, supertest_1.default)(mechanicTestApp)
            .patch(`/work-orders/${unassignedWorkOrderId}`)
            .set('Authorization', `Bearer ${token}`)
            .send({});
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(res.body).toHaveProperty('success', true);
    });
    (0, vitest_1.it)('TC-AUTH-15: returns 404 when mechanic targets a non-existent work order', async () => {
        const token = (0, jwt_1.signToken)({ sub: mechanicEmployeeId, role: 'MECHANIC' });
        const res = await (0, supertest_1.default)(mechanicTestApp)
            .patch('/work-orders/non-existent-id')
            .set('Authorization', `Bearer ${token}`)
            .send({});
        (0, vitest_1.expect)(res.status).toBe(404);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
    });
});
