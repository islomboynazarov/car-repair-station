"use strict";
/**
 * Integration tests for INC-10 — Payment API.
 *
 * Covers POST /api/work-orders/:id/payments and GET /api/work-orders/:id/payments
 *
 * TC-PAY-01: POST with { amount, method } creates Payment row, increments paidAmount,
 *            writes AMOUNT_CHANGE AuditLog row — returns 201
 * TC-PAY-02: GET returns all payment records for the work order
 * TC-PAY-03: After payments summing to totalAmount, transitioning to Paid (via PATCH
 *            /api/work-orders/:id/status) succeeds with 200
 * TC-PAY-04: POST payment on a Closed work order returns 409
 * TC-PAY-05: MECHANIC token cannot record a payment — returns 403
 * TC-PAY-06: amount: 0 returns 400
 * TC-PAY-07: amount: -1 returns 400
 * TC-PAY-08: Returns 401 without authentication token
 * TC-PAY-09: Returns 404 for unknown work order id
 * TC-PAY-10: Multiple payments accumulate paidAmount correctly
 */
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
process.env.JWT_SECRET = 'test-jwt-secret-inc10-pay';
const vitest_1 = require("vitest");
const supertest_1 = __importDefault(require("supertest"));
const db_1 = require("../test-helpers/db");
const app_1 = __importDefault(require("../test-helpers/app"));
const password_1 = require("../utils/password");
const jwt_1 = require("../utils/jwt");
// Token holders
let adminToken;
let advisorToken;
let mechanicToken;
// Seeded IDs
let adminId;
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
    // Create employees
    const adminHash = await (0, password_1.hashPassword)('AdminPass123!');
    const admin = await db_1.testPrisma.employee.create({
        data: { fullName: 'PAY Test Admin', role: 'ADMIN', hourlyRate: 0, passwordHash: adminHash },
    });
    adminId = admin.id;
    adminToken = (0, jwt_1.signToken)({ sub: admin.id, role: 'ADMIN' });
    const advisorHash = await (0, password_1.hashPassword)('AdvPass456!');
    const advisor = await db_1.testPrisma.employee.create({
        data: { fullName: 'PAY Test Advisor', role: 'ADVISOR', hourlyRate: 25, passwordHash: advisorHash },
    });
    advisorId = advisor.id;
    advisorToken = (0, jwt_1.signToken)({ sub: advisor.id, role: 'ADVISOR' });
    const mechHash = await (0, password_1.hashPassword)('MechPass789!');
    const mechanic = await db_1.testPrisma.employee.create({
        data: { fullName: 'PAY Test Mechanic', role: 'MECHANIC', hourlyRate: 20, passwordHash: mechHash },
    });
    mechanicToken = (0, jwt_1.signToken)({ sub: mechanic.id, role: 'MECHANIC' });
    // Create customer and vehicle
    const customer = await db_1.testPrisma.customer.create({
        data: { fullName: 'PAY Test Customer', phone: '+1-555-PAY-0001' },
    });
    const vehicle = await db_1.testPrisma.vehicle.create({
        data: {
            customerId: customer.id,
            make: 'Honda',
            model: 'Civic',
            year: 2022,
            vin: 'PAY-TEST-VIN-00001',
            licensePlate: 'PAY001',
            mileage: 5000,
            color: 'Blue',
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
// TC-PAY-01: POST creates Payment, increments paidAmount, writes AMOUNT_CHANGE
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('POST /api/work-orders/:id/payments — happy path', () => {
    (0, vitest_1.it)('TC-PAY-01: creates Payment row, increments paidAmount, writes AMOUNT_CHANGE AuditLog', async () => {
        const woId = await seedWorkOrder({ status: 'InProgress', totalAmount: 300, paidAmount: 0 });
        // Clear audit logs for clean assertion
        await db_1.testPrisma.auditLog.deleteMany({ where: { workOrderId: woId } });
        const res = await (0, supertest_1.default)(app_1.default)
            .post(`/api/work-orders/${woId}/payments`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ amount: 150, method: 'CASH' });
        (0, vitest_1.expect)(res.status).toBe(201);
        (0, vitest_1.expect)(res.body).toHaveProperty('id');
        (0, vitest_1.expect)(res.body.workOrderId).toBe(woId);
        (0, vitest_1.expect)(res.body.amount).toBe(150);
        (0, vitest_1.expect)(res.body.method).toBe('CASH');
        (0, vitest_1.expect)(res.body).toHaveProperty('paidAt');
        // Verify the Payment row exists in the DB
        const payment = await db_1.testPrisma.payment.findUnique({ where: { id: res.body.id } });
        (0, vitest_1.expect)(payment).not.toBeNull();
        (0, vitest_1.expect)(payment.amount).toBe(150);
        // Verify WorkOrder.paidAmount was incremented
        const updated = await db_1.testPrisma.workOrder.findUnique({ where: { id: woId } });
        (0, vitest_1.expect)(updated.paidAmount).toBe(150);
        // Verify AMOUNT_CHANGE AuditLog was written
        const logs = await db_1.testPrisma.auditLog.findMany({
            where: { workOrderId: woId, action: 'AMOUNT_CHANGE' },
        });
        (0, vitest_1.expect)(logs).toHaveLength(1);
        (0, vitest_1.expect)(logs[0].fromValue).toBe('0');
        (0, vitest_1.expect)(logs[0].toValue).toBe('150');
        (0, vitest_1.expect)(logs[0].actorId).toBe(adminId);
    });
});
// ---------------------------------------------------------------------------
// TC-PAY-02: GET returns all payment records
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('GET /api/work-orders/:id/payments', () => {
    (0, vitest_1.it)('TC-PAY-02: returns all payment records for the work order', async () => {
        const woId = await seedWorkOrder({ status: 'InProgress', totalAmount: 400, paidAmount: 0 });
        // Record two payments
        await (0, supertest_1.default)(app_1.default)
            .post(`/api/work-orders/${woId}/payments`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ amount: 100, method: 'CARD' });
        await (0, supertest_1.default)(app_1.default)
            .post(`/api/work-orders/${woId}/payments`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ amount: 200, method: 'CASH' });
        const res = await (0, supertest_1.default)(app_1.default)
            .get(`/api/work-orders/${woId}/payments`)
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(Array.isArray(res.body)).toBe(true);
        (0, vitest_1.expect)(res.body).toHaveLength(2);
        const amounts = res.body.map((p) => p.amount).sort();
        (0, vitest_1.expect)(amounts).toEqual([100, 200]);
    });
    (0, vitest_1.it)('TC-PAY-02b: GET returns empty array when no payments recorded', async () => {
        const woId = await seedWorkOrder({ status: 'Appointment' });
        const res = await (0, supertest_1.default)(app_1.default)
            .get(`/api/work-orders/${woId}/payments`)
            .set('Authorization', `Bearer ${advisorToken}`);
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(res.body).toEqual([]);
    });
});
// ---------------------------------------------------------------------------
// TC-PAY-03: After payments summing to totalAmount, transition to Paid succeeds
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('Payment → Paid transition', () => {
    (0, vitest_1.it)('TC-PAY-03: after payments summing to totalAmount, PATCH status to Paid returns 200', async () => {
        // Create a WO in Ready state with totalAmount = 200
        const woId = await seedWorkOrder({ status: 'Ready', totalAmount: 200, paidAmount: 0 });
        // Record payment of 200 (paidAmount becomes 200 == totalAmount)
        const payRes = await (0, supertest_1.default)(app_1.default)
            .post(`/api/work-orders/${woId}/payments`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ amount: 200, method: 'TRANSFER' });
        (0, vitest_1.expect)(payRes.status).toBe(201);
        // Now transition to Paid
        const statusRes = await (0, supertest_1.default)(app_1.default)
            .patch(`/api/work-orders/${woId}/status`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ status: 'Paid' });
        (0, vitest_1.expect)(statusRes.status).toBe(200);
        (0, vitest_1.expect)(statusRes.body.status).toBe('Paid');
    });
    (0, vitest_1.it)('TC-PAY-03b: split payments summing to totalAmount allow transition to Paid', async () => {
        // Create a WO in Ready state with totalAmount = 300
        const woId = await seedWorkOrder({ status: 'Ready', totalAmount: 300, paidAmount: 0 });
        // Record two partial payments: 100 + 200
        await (0, supertest_1.default)(app_1.default)
            .post(`/api/work-orders/${woId}/payments`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ amount: 100, method: 'CASH' });
        await (0, supertest_1.default)(app_1.default)
            .post(`/api/work-orders/${woId}/payments`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ amount: 200, method: 'CARD' });
        // Verify paidAmount is now 300
        const wo = await db_1.testPrisma.workOrder.findUnique({ where: { id: woId } });
        (0, vitest_1.expect)(wo.paidAmount).toBe(300);
        // Transition to Paid
        const statusRes = await (0, supertest_1.default)(app_1.default)
            .patch(`/api/work-orders/${woId}/status`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ status: 'Paid' });
        (0, vitest_1.expect)(statusRes.status).toBe(200);
        (0, vitest_1.expect)(statusRes.body.status).toBe('Paid');
    });
});
// ---------------------------------------------------------------------------
// TC-PAY-04: POST on Closed work order returns 409
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('POST payment on Closed work order', () => {
    (0, vitest_1.it)('TC-PAY-04: returns 409 when recording payment on a Closed work order', async () => {
        const woId = await seedWorkOrder({ status: 'Closed', totalAmount: 100, paidAmount: 100 });
        const res = await (0, supertest_1.default)(app_1.default)
            .post(`/api/work-orders/${woId}/payments`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ amount: 50, method: 'CASH' });
        (0, vitest_1.expect)(res.status).toBe(409);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
    });
});
// ---------------------------------------------------------------------------
// TC-PAY-05: MECHANIC token returns 403
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('MECHANIC RBAC', () => {
    (0, vitest_1.it)('TC-PAY-05: MECHANIC token cannot record a payment — returns 403', async () => {
        const woId = await seedWorkOrder({ status: 'InProgress', totalAmount: 100, paidAmount: 0 });
        const res = await (0, supertest_1.default)(app_1.default)
            .post(`/api/work-orders/${woId}/payments`)
            .set('Authorization', `Bearer ${mechanicToken}`)
            .send({ amount: 100, method: 'CASH' });
        (0, vitest_1.expect)(res.status).toBe(403);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
    });
});
// ---------------------------------------------------------------------------
// TC-PAY-06, TC-PAY-07: Invalid amount values return 400
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('POST payment — invalid amount validation', () => {
    (0, vitest_1.it)('TC-PAY-06: amount: 0 returns 400', async () => {
        const woId = await seedWorkOrder({ status: 'InProgress', totalAmount: 100, paidAmount: 0 });
        const res = await (0, supertest_1.default)(app_1.default)
            .post(`/api/work-orders/${woId}/payments`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ amount: 0, method: 'CASH' });
        (0, vitest_1.expect)(res.status).toBe(400);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
    });
    (0, vitest_1.it)('TC-PAY-07: amount: -1 returns 400', async () => {
        const woId = await seedWorkOrder({ status: 'InProgress', totalAmount: 100, paidAmount: 0 });
        const res = await (0, supertest_1.default)(app_1.default)
            .post(`/api/work-orders/${woId}/payments`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ amount: -1, method: 'CASH' });
        (0, vitest_1.expect)(res.status).toBe(400);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
    });
    (0, vitest_1.it)('TC-PAY-06b: amount: -100 returns 400', async () => {
        const woId = await seedWorkOrder({ status: 'InProgress', totalAmount: 100, paidAmount: 0 });
        const res = await (0, supertest_1.default)(app_1.default)
            .post(`/api/work-orders/${woId}/payments`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ amount: -100, method: 'CARD' });
        (0, vitest_1.expect)(res.status).toBe(400);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
    });
    (0, vitest_1.it)('TC-PAY-06c: missing amount returns 400', async () => {
        const woId = await seedWorkOrder({ status: 'InProgress', totalAmount: 100, paidAmount: 0 });
        const res = await (0, supertest_1.default)(app_1.default)
            .post(`/api/work-orders/${woId}/payments`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ method: 'CASH' });
        (0, vitest_1.expect)(res.status).toBe(400);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
    });
});
// ---------------------------------------------------------------------------
// TC-PAY-08: 401 without authentication token
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('Authentication guard', () => {
    (0, vitest_1.it)('TC-PAY-08: returns 401 without authentication token', async () => {
        const woId = await seedWorkOrder({ status: 'InProgress', totalAmount: 100, paidAmount: 0 });
        const res = await (0, supertest_1.default)(app_1.default)
            .post(`/api/work-orders/${woId}/payments`)
            .send({ amount: 50, method: 'CASH' });
        (0, vitest_1.expect)(res.status).toBe(401);
    });
});
// ---------------------------------------------------------------------------
// TC-PAY-09: 404 for unknown work order id
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('POST payment — 404 for unknown work order', () => {
    (0, vitest_1.it)('TC-PAY-09: returns 404 for unknown work order id', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .post('/api/work-orders/non-existent-wo-id-pay/payments')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ amount: 50, method: 'CASH' });
        (0, vitest_1.expect)(res.status).toBe(404);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
    });
});
// ---------------------------------------------------------------------------
// TC-PAY-10: Multiple payments accumulate paidAmount
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('Payment accumulation', () => {
    (0, vitest_1.it)('TC-PAY-10: multiple payments accumulate paidAmount (do not replace it)', async () => {
        const woId = await seedWorkOrder({ status: 'InProgress', totalAmount: 600, paidAmount: 0 });
        // First payment
        await (0, supertest_1.default)(app_1.default)
            .post(`/api/work-orders/${woId}/payments`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ amount: 200, method: 'CASH' });
        // Verify paidAmount after first payment
        const afterFirst = await db_1.testPrisma.workOrder.findUnique({ where: { id: woId } });
        (0, vitest_1.expect)(afterFirst.paidAmount).toBe(200);
        // Second payment
        await (0, supertest_1.default)(app_1.default)
            .post(`/api/work-orders/${woId}/payments`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ amount: 150, method: 'CARD' });
        // Verify paidAmount accumulated (not replaced)
        const afterSecond = await db_1.testPrisma.workOrder.findUnique({ where: { id: woId } });
        (0, vitest_1.expect)(afterSecond.paidAmount).toBe(350);
        // Third payment
        await (0, supertest_1.default)(app_1.default)
            .post(`/api/work-orders/${woId}/payments`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ amount: 250, method: 'TRANSFER' });
        // Verify final paidAmount
        const afterThird = await db_1.testPrisma.workOrder.findUnique({ where: { id: woId } });
        (0, vitest_1.expect)(afterThird.paidAmount).toBe(600);
    });
});
// ---------------------------------------------------------------------------
// ADVISOR can record payment
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('ADVISOR can record payment', () => {
    (0, vitest_1.it)('ADVISOR token can record a payment and returns 201', async () => {
        const woId = await seedWorkOrder({ status: 'InProgress', totalAmount: 50, paidAmount: 0 });
        const res = await (0, supertest_1.default)(app_1.default)
            .post(`/api/work-orders/${woId}/payments`)
            .set('Authorization', `Bearer ${advisorToken}`)
            .send({ amount: 50, method: 'CASH' });
        (0, vitest_1.expect)(res.status).toBe(201);
        (0, vitest_1.expect)(res.body.amount).toBe(50);
    });
});
// ---------------------------------------------------------------------------
// TC-PAY-11: POST on Cancelled work order returns 409
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('POST payment on Cancelled work order', () => {
    (0, vitest_1.it)('TC-PAY-11: returns 409 when recording payment on a Cancelled work order', async () => {
        const woId = await seedWorkOrder({ status: 'Cancelled', totalAmount: 100, paidAmount: 0 });
        const res = await (0, supertest_1.default)(app_1.default)
            .post(`/api/work-orders/${woId}/payments`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ amount: 50, method: 'CASH' });
        (0, vitest_1.expect)(res.status).toBe(409);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
    });
});
// ---------------------------------------------------------------------------
// TC-PAY-12: Overpayment — blocked by guard (returns 400)
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('POST payment — overpayment behavior', () => {
    (0, vitest_1.it)('TC-PAY-12: paying more than totalAmount is rejected with 400', async () => {
        const woId = await seedWorkOrder({ status: 'InProgress', totalAmount: 100, paidAmount: 0 });
        // Record 150 against a 100 total — should be blocked by overpayment guard
        const res = await (0, supertest_1.default)(app_1.default)
            .post(`/api/work-orders/${woId}/payments`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ amount: 150, method: 'CASH' });
        (0, vitest_1.expect)(res.status).toBe(400);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
        // paidAmount should remain 0 (payment was rejected)
        const wo = await db_1.testPrisma.workOrder.findUnique({ where: { id: woId } });
        (0, vitest_1.expect)(wo.paidAmount).toBe(0);
    });
});
// ---------------------------------------------------------------------------
// TC-PAY-13: AMOUNT_CHANGE AuditLog fromValue/toValue match paidAmount delta
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('POST payment — AMOUNT_CHANGE AuditLog details', () => {
    (0, vitest_1.it)('TC-PAY-13: AuditLog fromValue and toValue reflect paidAmount before and after payment', async () => {
        const woId = await seedWorkOrder({ status: 'InProgress', totalAmount: 400, paidAmount: 100 });
        await db_1.testPrisma.auditLog.deleteMany({ where: { workOrderId: woId } });
        await (0, supertest_1.default)(app_1.default)
            .post(`/api/work-orders/${woId}/payments`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ amount: 150, method: 'CARD' });
        const logs = await db_1.testPrisma.auditLog.findMany({
            where: { workOrderId: woId, action: 'AMOUNT_CHANGE' },
        });
        (0, vitest_1.expect)(logs).toHaveLength(1);
        (0, vitest_1.expect)(logs[0].fromValue).toBe('100');
        (0, vitest_1.expect)(logs[0].toValue).toBe('250');
    });
});
