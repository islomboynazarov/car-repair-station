"use strict";
/**
 * Integration tests for INC-08 — Line Item API.
 *
 * Tests:
 *   POST /api/work-orders/:id/line-items
 *     - adds a SERVICE line item, recalculates totalAmount, returns 201
 *     - adds a PART line item
 *     - after two line items (100 + 200 = 300), totalAmount equals 300
 *     - writes an AMOUNT_CHANGE AuditLog row on each add
 *     - returns 400 for invalid type
 *     - returns 400 for missing quantity
 *     - returns 404 for non-existent work order
 *     - MECHANIC assigned to work order can add line items (200)
 *     - MECHANIC not assigned receives 403
 *
 *   PATCH /api/work-orders/:id/line-items/:liId
 *     - updates quantity, recalculates totalAmount
 *     - updates unitPrice, recalculates totalAmount
 *     - writes an AMOUNT_CHANGE AuditLog row
 *     - returns 400 when no fields provided
 *     - returns 404 for non-existent line item
 *     - MECHANIC not assigned receives 403
 *
 *   DELETE /api/work-orders/:id/line-items/:liId
 *     - removes the line item, recalculates totalAmount
 *     - writes an AMOUNT_CHANGE AuditLog row
 *     - totalAmount equals 0 after all items removed
 *     - returns 404 for non-existent line item
 *     - MECHANIC not assigned receives 403
 */
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
process.env.JWT_SECRET = 'test-jwt-secret-inc08-li';
const vitest_1 = require("vitest");
const supertest_1 = __importDefault(require("supertest"));
const db_1 = require("../test-helpers/db");
const app_1 = __importDefault(require("../test-helpers/app"));
const password_1 = require("../utils/password");
const jwt_1 = require("../utils/jwt");
// Token holders
let adminToken;
let assignedMechanicToken;
let otherMechanicToken;
// Seeded IDs
let adminId;
let assignedMechanicId;
let otherMechanicId;
let vehicleId;
let advisorId;
// Work order reused across line-item tests (recreated in beforeEach)
let workOrderId;
// ---------------------------------------------------------------------------
// Suite setup / teardown
// ---------------------------------------------------------------------------
(0, vitest_1.beforeAll)(async () => {
    await (0, db_1.setupTestDb)();
    // Clean up any leftovers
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
        data: { fullName: 'LI Test Admin', role: 'ADMIN', hourlyRate: 0, passwordHash: adminHash },
    });
    adminId = admin.id;
    adminToken = (0, jwt_1.signToken)({ sub: admin.id, role: 'ADMIN' });
    // Also use the admin as the advisor for work orders
    advisorId = admin.id;
    const mechHash = await (0, password_1.hashPassword)('MechPass123!');
    const mechanic = await db_1.testPrisma.employee.create({
        data: { fullName: 'LI Assigned Mechanic', role: 'MECHANIC', hourlyRate: 20, passwordHash: mechHash },
    });
    assignedMechanicId = mechanic.id;
    assignedMechanicToken = (0, jwt_1.signToken)({ sub: mechanic.id, role: 'MECHANIC' });
    const otherHash = await (0, password_1.hashPassword)('OtherPass123!');
    const other = await db_1.testPrisma.employee.create({
        data: { fullName: 'LI Other Mechanic', role: 'MECHANIC', hourlyRate: 20, passwordHash: otherHash },
    });
    otherMechanicId = other.id;
    otherMechanicToken = (0, jwt_1.signToken)({ sub: other.id, role: 'MECHANIC' });
    // Create customer and vehicle
    const customer = await db_1.testPrisma.customer.create({
        data: { fullName: 'LI Test Customer', phone: '+1-555-LI-0001' },
    });
    const vehicle = await db_1.testPrisma.vehicle.create({
        data: {
            customerId: customer.id,
            make: 'Nissan',
            model: 'Altima',
            year: 2021,
            vin: 'LI-TEST-VIN-00001',
            licensePlate: 'LI001',
            mileage: 12000,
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
// Create a fresh work order (assigned to assignedMechanicId) before each test
// so each test starts with a clean state.
(0, vitest_1.beforeEach)(async () => {
    await db_1.testPrisma.auditLog.deleteMany();
    await db_1.testPrisma.lineItem.deleteMany();
    await db_1.testPrisma.workOrder.deleteMany();
    const wo = await db_1.testPrisma.workOrder.create({
        data: {
            vehicleId,
            advisorId,
            mechanicId: assignedMechanicId,
            intakeDate: new Date('2026-12-18T09:00:00Z'),
            complaint: 'Line item test complaint',
            status: 'Appointment',
            totalAmount: 0,
            paidAmount: 0,
        },
    });
    workOrderId = wo.id;
});
// ---------------------------------------------------------------------------
// POST /api/work-orders/:id/line-items
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('POST /api/work-orders/:id/line-items', () => {
    (0, vitest_1.it)('TC-LI-01: ADMIN can add a SERVICE line item — returns 201 and updated work order', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .post(`/api/work-orders/${workOrderId}/line-items`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({
            type: 'SERVICE',
            quantity: 2,
            unitPrice: 50,
        });
        (0, vitest_1.expect)(res.status).toBe(201);
        (0, vitest_1.expect)(res.body).toHaveProperty('id');
        (0, vitest_1.expect)(res.body.id).toBe(workOrderId);
        (0, vitest_1.expect)(res.body.totalAmount).toBe(100);
        (0, vitest_1.expect)(Array.isArray(res.body.lineItems)).toBe(true);
        (0, vitest_1.expect)(res.body.lineItems).toHaveLength(1);
        (0, vitest_1.expect)(res.body.lineItems[0].type).toBe('SERVICE');
        (0, vitest_1.expect)(res.body.lineItems[0].quantity).toBe(2);
        (0, vitest_1.expect)(res.body.lineItems[0].unitPrice).toBe(50);
        (0, vitest_1.expect)(res.body.lineItems[0].subtotal).toBe(100);
    });
    (0, vitest_1.it)('TC-LI-02: adds a PART line item', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .post(`/api/work-orders/${workOrderId}/line-items`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({
            type: 'PART',
            quantity: 4,
            unitPrice: 25,
        });
        (0, vitest_1.expect)(res.status).toBe(201);
        (0, vitest_1.expect)(res.body.totalAmount).toBe(100);
        (0, vitest_1.expect)(res.body.lineItems[0].type).toBe('PART');
    });
    (0, vitest_1.it)('TC-LI-03: after two line items (100 + 200), totalAmount equals 300', async () => {
        // Add first item: 2 * 50 = 100
        const res1 = await (0, supertest_1.default)(app_1.default)
            .post(`/api/work-orders/${workOrderId}/line-items`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ type: 'SERVICE', quantity: 2, unitPrice: 50 });
        (0, vitest_1.expect)(res1.status).toBe(201);
        (0, vitest_1.expect)(res1.body.totalAmount).toBe(100);
        // Add second item: 4 * 50 = 200
        const res2 = await (0, supertest_1.default)(app_1.default)
            .post(`/api/work-orders/${workOrderId}/line-items`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ type: 'PART', quantity: 4, unitPrice: 50 });
        (0, vitest_1.expect)(res2.status).toBe(201);
        (0, vitest_1.expect)(res2.body.totalAmount).toBe(300);
        (0, vitest_1.expect)(res2.body.lineItems).toHaveLength(2);
    });
    (0, vitest_1.it)('TC-LI-04: writes an AMOUNT_CHANGE AuditLog row when a line item is added', async () => {
        await (0, supertest_1.default)(app_1.default)
            .post(`/api/work-orders/${workOrderId}/line-items`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ type: 'SERVICE', quantity: 1, unitPrice: 150 });
        const logs = await db_1.testPrisma.auditLog.findMany({
            where: { workOrderId, action: 'AMOUNT_CHANGE' },
        });
        (0, vitest_1.expect)(logs).toHaveLength(1);
        (0, vitest_1.expect)(logs[0].fromValue).toBe('0');
        (0, vitest_1.expect)(logs[0].toValue).toBe('150');
        (0, vitest_1.expect)(logs[0].actorId).toBe(adminId);
    });
    (0, vitest_1.it)('TC-LI-05: assigned MECHANIC can add line items to their work order', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .post(`/api/work-orders/${workOrderId}/line-items`)
            .set('Authorization', `Bearer ${assignedMechanicToken}`)
            .send({ type: 'SERVICE', quantity: 1, unitPrice: 80 });
        (0, vitest_1.expect)(res.status).toBe(201);
        (0, vitest_1.expect)(res.body.totalAmount).toBe(80);
    });
    (0, vitest_1.it)('TC-LI-06: unassigned MECHANIC receives 403', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .post(`/api/work-orders/${workOrderId}/line-items`)
            .set('Authorization', `Bearer ${otherMechanicToken}`)
            .send({ type: 'SERVICE', quantity: 1, unitPrice: 80 });
        (0, vitest_1.expect)(res.status).toBe(403);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
    });
    (0, vitest_1.it)('TC-LI-07: returns 400 when type is invalid', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .post(`/api/work-orders/${workOrderId}/line-items`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ type: 'LABOR', quantity: 1, unitPrice: 50 });
        (0, vitest_1.expect)(res.status).toBe(400);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
    });
    (0, vitest_1.it)('TC-LI-08: returns 400 when quantity is missing', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .post(`/api/work-orders/${workOrderId}/line-items`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ type: 'SERVICE', unitPrice: 50 });
        (0, vitest_1.expect)(res.status).toBe(400);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
    });
    (0, vitest_1.it)('TC-LI-09: returns 400 when unitPrice is missing', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .post(`/api/work-orders/${workOrderId}/line-items`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ type: 'SERVICE', quantity: 1 });
        (0, vitest_1.expect)(res.status).toBe(400);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
    });
    (0, vitest_1.it)('TC-LI-10: returns 404 for non-existent work order', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .post('/api/work-orders/non-existent-id/line-items')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ type: 'SERVICE', quantity: 1, unitPrice: 50 });
        (0, vitest_1.expect)(res.status).toBe(404);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
    });
});
// ---------------------------------------------------------------------------
// PATCH /api/work-orders/:id/line-items/:liId
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('PATCH /api/work-orders/:id/line-items/:liId', () => {
    let lineItemId;
    // Add a line item before each test in this describe block
    (0, vitest_1.beforeEach)(async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .post(`/api/work-orders/${workOrderId}/line-items`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ type: 'SERVICE', quantity: 2, unitPrice: 50 });
        lineItemId = res.body.lineItems[0].id;
    });
    (0, vitest_1.it)('TC-LI-11: ADMIN can update quantity — recalculates totalAmount', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .patch(`/api/work-orders/${workOrderId}/line-items/${lineItemId}`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ quantity: 3 });
        (0, vitest_1.expect)(res.status).toBe(200);
        // 3 * 50 = 150
        (0, vitest_1.expect)(res.body.totalAmount).toBe(150);
        const updated = res.body.lineItems.find((li) => li.id === lineItemId);
        (0, vitest_1.expect)(updated.quantity).toBe(3);
        (0, vitest_1.expect)(updated.subtotal).toBe(150);
    });
    (0, vitest_1.it)('TC-LI-12: ADMIN can update unitPrice — recalculates totalAmount', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .patch(`/api/work-orders/${workOrderId}/line-items/${lineItemId}`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ unitPrice: 75 });
        (0, vitest_1.expect)(res.status).toBe(200);
        // 2 * 75 = 150
        (0, vitest_1.expect)(res.body.totalAmount).toBe(150);
        const updated = res.body.lineItems.find((li) => li.id === lineItemId);
        (0, vitest_1.expect)(updated.unitPrice).toBe(75);
        (0, vitest_1.expect)(updated.subtotal).toBe(150);
    });
    (0, vitest_1.it)('TC-LI-13: writes an AMOUNT_CHANGE AuditLog row when a line item is updated', async () => {
        // After beforeEach, we already have one AMOUNT_CHANGE log (from the POST)
        const countBefore = await db_1.testPrisma.auditLog.count({
            where: { workOrderId, action: 'AMOUNT_CHANGE' },
        });
        await (0, supertest_1.default)(app_1.default)
            .patch(`/api/work-orders/${workOrderId}/line-items/${lineItemId}`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ quantity: 5 });
        const countAfter = await db_1.testPrisma.auditLog.count({
            where: { workOrderId, action: 'AMOUNT_CHANGE' },
        });
        (0, vitest_1.expect)(countAfter).toBe(countBefore + 1);
    });
    (0, vitest_1.it)('TC-LI-14: returns 400 when no fields provided', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .patch(`/api/work-orders/${workOrderId}/line-items/${lineItemId}`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({});
        (0, vitest_1.expect)(res.status).toBe(400);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
    });
    (0, vitest_1.it)('TC-LI-15: returns 404 for non-existent line item', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .patch(`/api/work-orders/${workOrderId}/line-items/non-existent-li-id`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ quantity: 1 });
        (0, vitest_1.expect)(res.status).toBe(404);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
    });
    (0, vitest_1.it)('TC-LI-16: unassigned MECHANIC receives 403 on PATCH line item', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .patch(`/api/work-orders/${workOrderId}/line-items/${lineItemId}`)
            .set('Authorization', `Bearer ${otherMechanicToken}`)
            .send({ quantity: 5 });
        (0, vitest_1.expect)(res.status).toBe(403);
    });
    (0, vitest_1.it)('TC-LI-17: assigned MECHANIC can update a line item', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .patch(`/api/work-orders/${workOrderId}/line-items/${lineItemId}`)
            .set('Authorization', `Bearer ${assignedMechanicToken}`)
            .send({ quantity: 1 });
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(res.body.totalAmount).toBe(50); // 1 * 50
    });
});
// ---------------------------------------------------------------------------
// DELETE /api/work-orders/:id/line-items/:liId
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('DELETE /api/work-orders/:id/line-items/:liId', () => {
    let lineItemId;
    // Add a line item before each test
    (0, vitest_1.beforeEach)(async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .post(`/api/work-orders/${workOrderId}/line-items`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ type: 'SERVICE', quantity: 2, unitPrice: 60 });
        lineItemId = res.body.lineItems[0].id;
        // After POST, totalAmount should be 120
    });
    (0, vitest_1.it)('TC-LI-18: ADMIN can delete a line item — recalculates totalAmount', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .delete(`/api/work-orders/${workOrderId}/line-items/${lineItemId}`)
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(res.body.totalAmount).toBe(0);
        (0, vitest_1.expect)(res.body.lineItems).toHaveLength(0);
    });
    (0, vitest_1.it)('TC-LI-19: writes an AMOUNT_CHANGE AuditLog row when a line item is deleted', async () => {
        const countBefore = await db_1.testPrisma.auditLog.count({
            where: { workOrderId, action: 'AMOUNT_CHANGE' },
        });
        await (0, supertest_1.default)(app_1.default)
            .delete(`/api/work-orders/${workOrderId}/line-items/${lineItemId}`)
            .set('Authorization', `Bearer ${adminToken}`);
        const countAfter = await db_1.testPrisma.auditLog.count({
            where: { workOrderId, action: 'AMOUNT_CHANGE' },
        });
        (0, vitest_1.expect)(countAfter).toBe(countBefore + 1);
    });
    (0, vitest_1.it)('TC-LI-20: totalAmount is 0 after all line items are removed', async () => {
        // Add a second line item
        const res2 = await (0, supertest_1.default)(app_1.default)
            .post(`/api/work-orders/${workOrderId}/line-items`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ type: 'PART', quantity: 1, unitPrice: 30 });
        const lineItem2Id = res2.body.lineItems.find((li) => li.id !== lineItemId).id;
        // totalAmount should be 120 + 30 = 150
        (0, vitest_1.expect)(res2.body.totalAmount).toBe(150);
        // Delete first item
        await (0, supertest_1.default)(app_1.default)
            .delete(`/api/work-orders/${workOrderId}/line-items/${lineItemId}`)
            .set('Authorization', `Bearer ${adminToken}`);
        // Delete second item
        const finalRes = await (0, supertest_1.default)(app_1.default)
            .delete(`/api/work-orders/${workOrderId}/line-items/${lineItem2Id}`)
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(finalRes.status).toBe(200);
        (0, vitest_1.expect)(finalRes.body.totalAmount).toBe(0);
        (0, vitest_1.expect)(finalRes.body.lineItems).toHaveLength(0);
    });
    (0, vitest_1.it)('TC-LI-21: returns 404 for non-existent line item', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .delete(`/api/work-orders/${workOrderId}/line-items/non-existent-li-id`)
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(res.status).toBe(404);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
    });
    (0, vitest_1.it)('TC-LI-22: unassigned MECHANIC receives 403 on DELETE line item', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .delete(`/api/work-orders/${workOrderId}/line-items/${lineItemId}`)
            .set('Authorization', `Bearer ${otherMechanicToken}`);
        (0, vitest_1.expect)(res.status).toBe(403);
    });
    (0, vitest_1.it)('TC-LI-23: assigned MECHANIC can delete a line item', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .delete(`/api/work-orders/${workOrderId}/line-items/${lineItemId}`)
            .set('Authorization', `Bearer ${assignedMechanicToken}`);
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(res.body.totalAmount).toBe(0);
    });
});
