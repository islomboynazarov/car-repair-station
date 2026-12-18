"use strict";
/**
 * Integration tests for INC-11 — Vehicle History endpoint.
 *
 * TC-HIST-01: GET /api/vehicles/:id/history returns work orders in descending
 *             intakeDate order
 * TC-HIST-02: Each work order in history includes lineItems and payments arrays
 * TC-HIST-03: History excludes work orders belonging to other vehicles
 * TC-HIST-04: Returns 404 for a non-existent vehicle ID
 * TC-HIST-05: Returns 404 for a soft-deleted vehicle
 * TC-HIST-06: Returns 401 without an authentication token
 */
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
process.env.JWT_SECRET = 'test-jwt-secret-inc11-hist';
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
let otherVehicleId;
// ---------------------------------------------------------------------------
// Suite setup / teardown
// ---------------------------------------------------------------------------
(0, vitest_1.beforeAll)(async () => {
    await (0, db_1.setupTestDb)();
    // Clean up any leftovers from previous test suites (file-parallel isolation)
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
        data: { fullName: 'HIST Test Admin', role: 'ADMIN', hourlyRate: 0, passwordHash: adminHash },
    });
    adminToken = (0, jwt_1.signToken)({ sub: admin.id, role: 'ADMIN' });
    const advisorHash = await (0, password_1.hashPassword)('AdvPass456!');
    const advisor = await db_1.testPrisma.employee.create({
        data: { fullName: 'HIST Test Advisor', role: 'ADVISOR', hourlyRate: 25, passwordHash: advisorHash },
    });
    advisorId = advisor.id;
    // Create two customers and two vehicles
    const customer1 = await db_1.testPrisma.customer.create({
        data: { fullName: 'HIST Customer One', phone: '+1-555-HIST-0001' },
    });
    const vehicle = await db_1.testPrisma.vehicle.create({
        data: {
            customerId: customer1.id,
            make: 'Toyota',
            model: 'Camry',
            year: 2020,
            vin: 'HIST-TEST-VIN-00001',
            licensePlate: 'HIST001',
            mileage: 10000,
            color: 'White',
        },
    });
    vehicleId = vehicle.id;
    const customer2 = await db_1.testPrisma.customer.create({
        data: { fullName: 'HIST Customer Two', phone: '+1-555-HIST-0002' },
    });
    const otherVehicle = await db_1.testPrisma.vehicle.create({
        data: {
            customerId: customer2.id,
            make: 'Ford',
            model: 'F-150',
            year: 2021,
            vin: 'HIST-TEST-VIN-00002',
            licensePlate: 'HIST002',
            mileage: 5000,
            color: 'Black',
        },
    });
    otherVehicleId = otherVehicle.id;
    // Work order 1 for vehicle1 — earliest intakeDate
    const wo1 = await db_1.testPrisma.workOrder.create({
        data: {
            vehicleId,
            advisorId,
            intakeDate: new Date('2024-01-15'),
            complaint: 'Oil change',
            status: 'Closed',
            totalAmount: 100,
            paidAmount: 100,
        },
    });
    // Add a line item to wo1 (no serviceId/partId — both are optional)
    await db_1.testPrisma.lineItem.create({
        data: {
            workOrderId: wo1.id,
            type: 'SERVICE',
            quantity: 1,
            unitPrice: 100,
            subtotal: 100,
        },
    });
    // Add a payment to wo1
    await db_1.testPrisma.payment.create({
        data: {
            workOrderId: wo1.id,
            amount: 100,
            method: 'CASH',
            paidAt: new Date('2024-01-15'),
        },
    });
    // Work order 2 for vehicle1 — middle intakeDate
    const wo2 = await db_1.testPrisma.workOrder.create({
        data: {
            vehicleId,
            advisorId,
            intakeDate: new Date('2024-06-20'),
            complaint: 'Brake replacement',
            status: 'Paid',
            totalAmount: 300,
            paidAmount: 300,
        },
    });
    await db_1.testPrisma.lineItem.create({
        data: {
            workOrderId: wo2.id,
            type: 'PART',
            quantity: 2,
            unitPrice: 150,
            subtotal: 300,
        },
    });
    await db_1.testPrisma.payment.create({
        data: {
            workOrderId: wo2.id,
            amount: 300,
            method: 'CARD',
            paidAt: new Date('2024-06-20'),
        },
    });
    // Work order 3 for vehicle1 — most recent intakeDate
    await db_1.testPrisma.workOrder.create({
        data: {
            vehicleId,
            advisorId,
            intakeDate: new Date('2025-01-01'),
            complaint: 'Tire rotation',
            status: 'InProgress',
            totalAmount: 50,
            paidAmount: 0,
        },
    });
    // Work order for the OTHER vehicle — must NOT appear in vehicle1's history
    await db_1.testPrisma.workOrder.create({
        data: {
            vehicleId: otherVehicleId,
            advisorId,
            intakeDate: new Date('2024-12-01'),
            complaint: 'Engine check',
            status: 'Appointment',
            totalAmount: 0,
            paidAmount: 0,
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
// TC-HIST-01: Descending intakeDate order
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('GET /api/vehicles/:id/history — ordering', () => {
    (0, vitest_1.it)('TC-HIST-01: returns work orders for the vehicle in descending intakeDate order', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .get(`/api/vehicles/${vehicleId}/history`)
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(Array.isArray(res.body)).toBe(true);
        // 3 work orders seeded for vehicle1
        (0, vitest_1.expect)(res.body).toHaveLength(3);
        // Verify descending order
        const dates = res.body.map((wo) => new Date(wo.intakeDate).getTime());
        (0, vitest_1.expect)(dates[0]).toBeGreaterThan(dates[1]);
        (0, vitest_1.expect)(dates[1]).toBeGreaterThan(dates[2]);
    });
});
// ---------------------------------------------------------------------------
// TC-HIST-02: Each work order includes lineItems and payments
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('GET /api/vehicles/:id/history — lineItems and payments included', () => {
    (0, vitest_1.it)('TC-HIST-02: each work order object has lineItems and payments arrays', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .get(`/api/vehicles/${vehicleId}/history`)
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(res.status).toBe(200);
        for (const wo of res.body) {
            (0, vitest_1.expect)(wo).toHaveProperty('lineItems');
            (0, vitest_1.expect)(Array.isArray(wo.lineItems)).toBe(true);
            (0, vitest_1.expect)(wo).toHaveProperty('payments');
            (0, vitest_1.expect)(Array.isArray(wo.payments)).toBe(true);
        }
        // The 'Brake replacement' work order (2024-06-20) has 1 lineItem and 1 payment
        const wo2 = res.body.find((wo) => wo.complaint === 'Brake replacement');
        (0, vitest_1.expect)(wo2).toBeDefined();
        (0, vitest_1.expect)(wo2.lineItems).toHaveLength(1);
        (0, vitest_1.expect)(wo2.payments).toHaveLength(1);
        // The 'Oil change' work order (2024-01-15) also has 1 lineItem and 1 payment
        const wo1 = res.body.find((wo) => wo.complaint === 'Oil change');
        (0, vitest_1.expect)(wo1).toBeDefined();
        (0, vitest_1.expect)(wo1.lineItems).toHaveLength(1);
        (0, vitest_1.expect)(wo1.payments).toHaveLength(1);
    });
});
// ---------------------------------------------------------------------------
// TC-HIST-03: Excludes work orders for other vehicles
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('GET /api/vehicles/:id/history — vehicle isolation', () => {
    (0, vitest_1.it)('TC-HIST-03: all returned work orders belong to the requested vehicle', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .get(`/api/vehicles/${vehicleId}/history`)
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(res.body).toHaveLength(3);
        for (const wo of res.body) {
            (0, vitest_1.expect)(wo.vehicleId).toBe(vehicleId);
        }
    });
    (0, vitest_1.it)('TC-HIST-03b: other vehicle returns only its own work orders', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .get(`/api/vehicles/${otherVehicleId}/history`)
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(res.body).toHaveLength(1);
        (0, vitest_1.expect)(res.body[0].vehicleId).toBe(otherVehicleId);
    });
});
// ---------------------------------------------------------------------------
// TC-HIST-04: 404 for non-existent vehicle
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('GET /api/vehicles/:id/history — 404 cases', () => {
    (0, vitest_1.it)('TC-HIST-04: returns 404 for a non-existent vehicle ID', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .get('/api/vehicles/non-existent-vehicle-id-hist/history')
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(res.status).toBe(404);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
    });
    // ---------------------------------------------------------------------------
    // TC-HIST-05: 404 for soft-deleted vehicle
    // ---------------------------------------------------------------------------
    (0, vitest_1.it)('TC-HIST-05: returns 404 for a soft-deleted vehicle', async () => {
        // Create a vehicle already marked as soft-deleted
        const customer = await db_1.testPrisma.customer.create({
            data: { fullName: 'HIST Deleted Cust', phone: '+1-555-HIST-0099' },
        });
        const deletedVehicle = await db_1.testPrisma.vehicle.create({
            data: {
                customerId: customer.id,
                make: 'BMW',
                model: '3 Series',
                year: 2019,
                vin: 'HIST-DELETED-VIN-99',
                licensePlate: 'HIST099',
                mileage: 30000,
                color: 'Blue',
                deletedAt: new Date(), // soft-deleted at creation
            },
        });
        const res = await (0, supertest_1.default)(app_1.default)
            .get(`/api/vehicles/${deletedVehicle.id}/history`)
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(res.status).toBe(404);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
    });
});
// ---------------------------------------------------------------------------
// TC-HIST-06: 401 without authentication token
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('GET /api/vehicles/:id/history — authentication', () => {
    (0, vitest_1.it)('TC-HIST-06: returns 401 without an authentication token', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .get(`/api/vehicles/${vehicleId}/history`);
        (0, vitest_1.expect)(res.status).toBe(401);
    });
});
