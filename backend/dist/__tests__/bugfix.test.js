"use strict";
/**
 * Regression tests for bugs fixed from context/QA_REPORT.md.
 *
 * BUG-02: Backend allows adding/modifying line items on terminal-state work orders
 * BUG-04: Overpayment accepted — boundary case (TC-PAY-12 covers -a and -b already)
 * BUG-07: Customer list card always shows "0 vehicles" (GET /api/customers missing vehicles relation)
 * BUG-08: Work Order detail page shows truncated raw IDs (missing vehicle/advisor/mechanic)
 * BUG-09: Work Orders table Vehicle column shows truncated vehicleId (missing vehicle relation)
 */
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
process.env.JWT_SECRET = 'test-jwt-secret-bugfix';
const vitest_1 = require("vitest");
const supertest_1 = __importDefault(require("supertest"));
const db_1 = require("../test-helpers/db");
const app_1 = __importDefault(require("../test-helpers/app"));
const password_1 = require("../utils/password");
const jwt_1 = require("../utils/jwt");
// Token holders
let adminToken;
// Seeded IDs
let adminId;
let advisorId;
let vehicleId;
let serviceId;
let partId;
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
        data: { fullName: 'BF Test Admin', role: 'ADMIN', hourlyRate: 0, passwordHash: adminHash },
    });
    adminId = admin.id;
    adminToken = (0, jwt_1.signToken)({ sub: admin.id, role: 'ADMIN' });
    const advisorHash = await (0, password_1.hashPassword)('AdvPass456!');
    const advisor = await db_1.testPrisma.employee.create({
        data: { fullName: 'BF Test Advisor', role: 'ADVISOR', hourlyRate: 25, passwordHash: advisorHash },
    });
    advisorId = advisor.id;
    // Create customer and vehicle
    const customer = await db_1.testPrisma.customer.create({
        data: { fullName: 'BF Test Customer', phone: '+1-555-BF-0001' },
    });
    const vehicle = await db_1.testPrisma.vehicle.create({
        data: {
            customerId: customer.id,
            make: 'Toyota',
            model: 'Corolla',
            year: 2022,
            vin: 'BF-TEST-VIN-00001',
            licensePlate: 'BF001',
            mileage: 15000,
            color: 'White',
        },
    });
    vehicleId = vehicle.id;
    // Create a service and part for line item tests
    const service = await db_1.testPrisma.service.create({
        data: {
            code: 'BF-SVC-001',
            name: 'BF Test Service',
            standardHours: 1,
            price: 100,
        },
    });
    serviceId = service.id;
    const part = await db_1.testPrisma.part.create({
        data: {
            sku: 'BF-PART-001',
            name: 'BF Test Part',
            purchasePrice: 20,
            salePrice: 40,
        },
    });
    partId = part.id;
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
            mechanicId: opts.mechanicId ?? null,
            intakeDate: new Date(),
            complaint: 'BF test complaint',
            status: opts.status,
            totalAmount: opts.totalAmount ?? 0,
            paidAmount: opts.paidAmount ?? 0,
        },
    });
    return wo.id;
}
// ---------------------------------------------------------------------------
// BUG-02: Terminal-state line item guard
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('BUG-02: Terminal-state line item guard — POST line items', () => {
    (0, vitest_1.it)('BUG-02-a: POST line item on a Closed work order returns 409', async () => {
        const woId = await seedWorkOrder({ status: 'Closed' });
        const res = await (0, supertest_1.default)(app_1.default)
            .post(`/api/work-orders/${woId}/line-items`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ type: 'SERVICE', serviceId, quantity: 1, unitPrice: 100 });
        (0, vitest_1.expect)(res.status).toBe(409);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
    });
    (0, vitest_1.it)('BUG-02-b: POST line item on a Cancelled work order returns 409', async () => {
        const woId = await seedWorkOrder({ status: 'Cancelled' });
        const res = await (0, supertest_1.default)(app_1.default)
            .post(`/api/work-orders/${woId}/line-items`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ type: 'SERVICE', serviceId, quantity: 1, unitPrice: 100 });
        (0, vitest_1.expect)(res.status).toBe(409);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
    });
    (0, vitest_1.it)('BUG-02-c: POST line item on a Paid work order returns 409', async () => {
        const woId = await seedWorkOrder({ status: 'Paid', totalAmount: 0, paidAmount: 0 });
        const res = await (0, supertest_1.default)(app_1.default)
            .post(`/api/work-orders/${woId}/line-items`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ type: 'SERVICE', serviceId, quantity: 1, unitPrice: 100 });
        (0, vitest_1.expect)(res.status).toBe(409);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
    });
    (0, vitest_1.it)('BUG-02-f: POST line item on an InProgress work order returns 201 (positive control)', async () => {
        const woId = await seedWorkOrder({ status: 'InProgress' });
        const res = await (0, supertest_1.default)(app_1.default)
            .post(`/api/work-orders/${woId}/line-items`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ type: 'SERVICE', serviceId, quantity: 1, unitPrice: 100 });
        (0, vitest_1.expect)(res.status).toBe(201);
        (0, vitest_1.expect)(res.body).toHaveProperty('id');
    });
});
(0, vitest_1.describe)('BUG-02: Terminal-state line item guard — PATCH and DELETE', () => {
    (0, vitest_1.it)('BUG-02-d: PATCH line item on a Closed work order returns 409', async () => {
        // Create WO in InProgress, add a line item directly, then force it to Closed
        const woId = await seedWorkOrder({ status: 'InProgress' });
        const li = await db_1.testPrisma.lineItem.create({
            data: {
                workOrderId: woId,
                type: 'SERVICE',
                serviceId,
                quantity: 1,
                unitPrice: 100,
                subtotal: 100,
            },
        });
        // Force work order to Closed
        await db_1.testPrisma.workOrder.update({
            where: { id: woId },
            data: { status: 'Closed' },
        });
        const res = await (0, supertest_1.default)(app_1.default)
            .patch(`/api/work-orders/${woId}/line-items/${li.id}`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ quantity: 2 });
        (0, vitest_1.expect)(res.status).toBe(409);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
    });
    (0, vitest_1.it)('BUG-02-e: DELETE line item on a Closed work order returns 409', async () => {
        const woId = await seedWorkOrder({ status: 'InProgress' });
        const li = await db_1.testPrisma.lineItem.create({
            data: {
                workOrderId: woId,
                type: 'PART',
                partId,
                quantity: 1,
                unitPrice: 40,
                subtotal: 40,
            },
        });
        // Force work order to Closed
        await db_1.testPrisma.workOrder.update({
            where: { id: woId },
            data: { status: 'Closed' },
        });
        const res = await (0, supertest_1.default)(app_1.default)
            .delete(`/api/work-orders/${woId}/line-items/${li.id}`)
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(res.status).toBe(409);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
    });
});
// ---------------------------------------------------------------------------
// BUG-04: Overpayment guard — boundary case (TC-PAY-12 in payments.test.ts
// already covers the rejection; this adds the exact-balance boundary)
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('BUG-04: Overpayment guard — exact-balance boundary (BUG-04-c)', () => {
    (0, vitest_1.it)('BUG-04-c: recording a payment equal to the remaining balance succeeds with 201', async () => {
        const woId = await seedWorkOrder({ status: 'InProgress', totalAmount: 150, paidAmount: 50 });
        // Remaining balance = 150 - 50 = 100; payment of exactly 100 must be accepted
        const res = await (0, supertest_1.default)(app_1.default)
            .post(`/api/work-orders/${woId}/payments`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ amount: 100, method: 'CASH' });
        (0, vitest_1.expect)(res.status).toBe(201);
        const wo = await db_1.testPrisma.workOrder.findUnique({ where: { id: woId } });
        (0, vitest_1.expect)(wo.paidAmount).toBe(150);
    });
});
// ---------------------------------------------------------------------------
// BUG-07: Customer list includes vehicles relation
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('BUG-07: GET /api/customers includes vehicles relation', () => {
    (0, vitest_1.it)('BUG-07-a: each customer object in the list has a vehicles array', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .get('/api/customers')
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(Array.isArray(res.body)).toBe(true);
        (0, vitest_1.expect)(res.body.length).toBeGreaterThan(0);
        const cust = res.body.find((c) => c.phone === '+1-555-BF-0001');
        (0, vitest_1.expect)(cust).toBeDefined();
        (0, vitest_1.expect)(Array.isArray(cust.vehicles)).toBe(true);
    });
    (0, vitest_1.it)('BUG-07-b: vehicles array length equals the number of non-deleted vehicles', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .get('/api/customers')
            .set('Authorization', `Bearer ${adminToken}`);
        const cust = res.body.find((c) => c.phone === '+1-555-BF-0001');
        // The seeded customer has exactly 1 non-deleted vehicle
        (0, vitest_1.expect)(cust.vehicles).toHaveLength(1);
    });
    (0, vitest_1.it)('BUG-07-c: soft-deleted vehicles are excluded from the vehicles array', async () => {
        // Add a soft-deleted vehicle for the BF customer
        const customer = await db_1.testPrisma.customer.findFirst({
            where: { phone: '+1-555-BF-0001' },
        });
        const deletedVehicle = await db_1.testPrisma.vehicle.create({
            data: {
                customerId: customer.id,
                make: 'Ford',
                model: 'Focus',
                year: 2019,
                vin: 'BF-DEL-VIN-001',
                licensePlate: 'BFDEL01',
                mileage: 30000,
                color: 'Black',
                deletedAt: new Date(),
            },
        });
        const res = await (0, supertest_1.default)(app_1.default)
            .get('/api/customers')
            .set('Authorization', `Bearer ${adminToken}`);
        const cust = res.body.find((c) => c.phone === '+1-555-BF-0001');
        // Still 1: the soft-deleted vehicle is excluded
        (0, vitest_1.expect)(cust.vehicles).toHaveLength(1);
        const vehicleIds = cust.vehicles.map((v) => v.id);
        (0, vitest_1.expect)(vehicleIds).not.toContain(deletedVehicle.id);
    });
});
// ---------------------------------------------------------------------------
// BUG-08: Work Order detail includes vehicle/advisor/mechanic names
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('BUG-08: GET /api/work-orders/:id includes related entity names', () => {
    (0, vitest_1.it)('BUG-08-a: response includes vehicle object with make, model, year', async () => {
        const woId = await seedWorkOrder({ status: 'Appointment' });
        const res = await (0, supertest_1.default)(app_1.default)
            .get(`/api/work-orders/${woId}`)
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(res.body.vehicle).toBeDefined();
        (0, vitest_1.expect)(res.body.vehicle.make).toBe('Toyota');
        (0, vitest_1.expect)(res.body.vehicle.model).toBe('Corolla');
        (0, vitest_1.expect)(res.body.vehicle.year).toBe(2022);
    });
    (0, vitest_1.it)('BUG-08-b: response includes advisor object with fullName', async () => {
        const woId = await seedWorkOrder({ status: 'Appointment' });
        const res = await (0, supertest_1.default)(app_1.default)
            .get(`/api/work-orders/${woId}`)
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(res.body.advisor).toBeDefined();
        (0, vitest_1.expect)(typeof res.body.advisor.fullName).toBe('string');
        (0, vitest_1.expect)(res.body.advisor.fullName.length).toBeGreaterThan(0);
    });
    (0, vitest_1.it)('BUG-08-c: response includes mechanic object with fullName when mechanicId is set', async () => {
        // Create a WO with mechanicId pointing to the admin employee
        const wo = await db_1.testPrisma.workOrder.create({
            data: {
                vehicleId,
                advisorId,
                mechanicId: adminId,
                intakeDate: new Date(),
                complaint: 'BF mechanic test',
                status: 'InProgress',
                totalAmount: 0,
                paidAmount: 0,
            },
        });
        const res = await (0, supertest_1.default)(app_1.default)
            .get(`/api/work-orders/${wo.id}`)
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(res.body.mechanic).toBeDefined();
        (0, vitest_1.expect)(res.body.mechanic.fullName).toBe('BF Test Admin');
    });
    (0, vitest_1.it)('BUG-08-d: mechanic field is absent (not null-crashing) when mechanicId is null', async () => {
        // Work order with no mechanic assigned
        const woId = await seedWorkOrder({ status: 'Appointment' });
        const res = await (0, supertest_1.default)(app_1.default)
            .get(`/api/work-orders/${woId}`)
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(res.status).toBe(200);
        // mechanic should be undefined or null, not causing a 500 error
        (0, vitest_1.expect)(res.body.mechanic === undefined || res.body.mechanic === null).toBe(true);
    });
});
// ---------------------------------------------------------------------------
// BUG-09: Work Order list includes vehicle relation
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('BUG-09: GET /api/work-orders includes vehicle relation', () => {
    (0, vitest_1.it)('BUG-09-a: each work order in the list includes vehicle object with make, model, year', async () => {
        const woId = await seedWorkOrder({ status: 'InProgress' });
        const res = await (0, supertest_1.default)(app_1.default)
            .get('/api/work-orders')
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(Array.isArray(res.body)).toBe(true);
        const wo = res.body.find((w) => w.id === woId);
        (0, vitest_1.expect)(wo).toBeDefined();
        (0, vitest_1.expect)(wo.vehicle).toBeDefined();
        (0, vitest_1.expect)(wo.vehicle.make).toBe('Toyota');
        (0, vitest_1.expect)(wo.vehicle.model).toBe('Corolla');
        (0, vitest_1.expect)(wo.vehicle.year).toBe(2022);
    });
});
