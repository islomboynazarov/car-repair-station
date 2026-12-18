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

process.env.JWT_SECRET = 'test-jwt-secret-inc08-li';

import { beforeAll, afterAll, beforeEach, describe, it, expect } from 'vitest';
import request from 'supertest';
import { setupTestDb, teardownTestDb, testPrisma } from '../test-helpers/db';
import app from '../test-helpers/app';
import { hashPassword } from '../utils/password';
import { signToken } from '../utils/jwt';

// Token holders
let adminToken: string;
let assignedMechanicToken: string;
let otherMechanicToken: string;

// Seeded IDs
let adminId:              string;
let assignedMechanicId:   string;
let otherMechanicId:      string;
let vehicleId:            string;
let advisorId:            string;

// Work order reused across line-item tests (recreated in beforeEach)
let workOrderId: string;

// ---------------------------------------------------------------------------
// Suite setup / teardown
// ---------------------------------------------------------------------------

beforeAll(async () => {
  await setupTestDb();

  // Clean up any leftovers
  await testPrisma.auditLog.deleteMany();
  await testPrisma.lineItem.deleteMany();
  await testPrisma.payment.deleteMany();
  await testPrisma.workOrder.deleteMany();
  await testPrisma.vehicle.deleteMany();
  await testPrisma.customer.deleteMany();
  await testPrisma.part.deleteMany();
  await testPrisma.service.deleteMany();
  await testPrisma.employee.deleteMany();

  // Create employees
  const adminHash = await hashPassword('AdminPass123!');
  const admin = await testPrisma.employee.create({
    data: { fullName: 'LI Test Admin', role: 'ADMIN', hourlyRate: 0, passwordHash: adminHash },
  });
  adminId = admin.id;
  adminToken = signToken({ sub: admin.id, role: 'ADMIN' });

  // Also use the admin as the advisor for work orders
  advisorId = admin.id;

  const mechHash = await hashPassword('MechPass123!');
  const mechanic = await testPrisma.employee.create({
    data: { fullName: 'LI Assigned Mechanic', role: 'MECHANIC', hourlyRate: 20, passwordHash: mechHash },
  });
  assignedMechanicId = mechanic.id;
  assignedMechanicToken = signToken({ sub: mechanic.id, role: 'MECHANIC' });

  const otherHash = await hashPassword('OtherPass123!');
  const other = await testPrisma.employee.create({
    data: { fullName: 'LI Other Mechanic', role: 'MECHANIC', hourlyRate: 20, passwordHash: otherHash },
  });
  otherMechanicId = other.id;
  otherMechanicToken = signToken({ sub: other.id, role: 'MECHANIC' });

  // Create customer and vehicle
  const customer = await testPrisma.customer.create({
    data: { fullName: 'LI Test Customer', phone: '+1-555-LI-0001' },
  });

  const vehicle = await testPrisma.vehicle.create({
    data: {
      customerId:   customer.id,
      make:         'Nissan',
      model:        'Altima',
      year:         2021,
      vin:          'LI-TEST-VIN-00001',
      licensePlate: 'LI001',
      mileage:      12000,
      color:        'Silver',
    },
  });
  vehicleId = vehicle.id;
});

afterAll(async () => {
  await testPrisma.auditLog.deleteMany();
  await testPrisma.lineItem.deleteMany();
  await testPrisma.payment.deleteMany();
  await testPrisma.workOrder.deleteMany();
  await testPrisma.vehicle.deleteMany();
  await testPrisma.customer.deleteMany();
  await testPrisma.part.deleteMany();
  await testPrisma.service.deleteMany();
  await testPrisma.employee.deleteMany();
  await teardownTestDb();
});

// Create a fresh work order (assigned to assignedMechanicId) before each test
// so each test starts with a clean state.
beforeEach(async () => {
  await testPrisma.auditLog.deleteMany();
  await testPrisma.lineItem.deleteMany();
  await testPrisma.workOrder.deleteMany();

  const wo = await testPrisma.workOrder.create({
    data: {
      vehicleId,
      advisorId,
      mechanicId: assignedMechanicId,
      intakeDate: new Date('2026-12-18T09:00:00Z'),
      complaint:  'Line item test complaint',
      status:     'Appointment',
      totalAmount: 0,
      paidAmount:  0,
    },
  });
  workOrderId = wo.id;
});

// ---------------------------------------------------------------------------
// POST /api/work-orders/:id/line-items
// ---------------------------------------------------------------------------

describe('POST /api/work-orders/:id/line-items', () => {
  it('TC-LI-01: ADMIN can add a SERVICE line item — returns 201 and updated work order', async () => {
    const res = await request(app)
      .post(`/api/work-orders/${workOrderId}/line-items`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        type:      'SERVICE',
        quantity:  2,
        unitPrice: 50,
      });

    expect(res.status).toBe(201);
    expect(res.body).toHaveProperty('id');
    expect(res.body.id).toBe(workOrderId);
    expect(res.body.totalAmount).toBe(100);
    expect(Array.isArray(res.body.lineItems)).toBe(true);
    expect(res.body.lineItems).toHaveLength(1);
    expect(res.body.lineItems[0].type).toBe('SERVICE');
    expect(res.body.lineItems[0].quantity).toBe(2);
    expect(res.body.lineItems[0].unitPrice).toBe(50);
    expect(res.body.lineItems[0].subtotal).toBe(100);
  });

  it('TC-LI-02: adds a PART line item', async () => {
    const res = await request(app)
      .post(`/api/work-orders/${workOrderId}/line-items`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        type:      'PART',
        quantity:  4,
        unitPrice: 25,
      });

    expect(res.status).toBe(201);
    expect(res.body.totalAmount).toBe(100);
    expect(res.body.lineItems[0].type).toBe('PART');
  });

  it('TC-LI-03: after two line items (100 + 200), totalAmount equals 300', async () => {
    // Add first item: 2 * 50 = 100
    const res1 = await request(app)
      .post(`/api/work-orders/${workOrderId}/line-items`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ type: 'SERVICE', quantity: 2, unitPrice: 50 });

    expect(res1.status).toBe(201);
    expect(res1.body.totalAmount).toBe(100);

    // Add second item: 4 * 50 = 200
    const res2 = await request(app)
      .post(`/api/work-orders/${workOrderId}/line-items`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ type: 'PART', quantity: 4, unitPrice: 50 });

    expect(res2.status).toBe(201);
    expect(res2.body.totalAmount).toBe(300);
    expect(res2.body.lineItems).toHaveLength(2);
  });

  it('TC-LI-04: writes an AMOUNT_CHANGE AuditLog row when a line item is added', async () => {
    await request(app)
      .post(`/api/work-orders/${workOrderId}/line-items`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ type: 'SERVICE', quantity: 1, unitPrice: 150 });

    const logs = await testPrisma.auditLog.findMany({
      where: { workOrderId, action: 'AMOUNT_CHANGE' },
    });
    expect(logs).toHaveLength(1);
    expect(logs[0].fromValue).toBe('0');
    expect(logs[0].toValue).toBe('150');
    expect(logs[0].actorId).toBe(adminId);
  });

  it('TC-LI-05: assigned MECHANIC can add line items to their work order', async () => {
    const res = await request(app)
      .post(`/api/work-orders/${workOrderId}/line-items`)
      .set('Authorization', `Bearer ${assignedMechanicToken}`)
      .send({ type: 'SERVICE', quantity: 1, unitPrice: 80 });

    expect(res.status).toBe(201);
    expect(res.body.totalAmount).toBe(80);
  });

  it('TC-LI-06: unassigned MECHANIC receives 403', async () => {
    const res = await request(app)
      .post(`/api/work-orders/${workOrderId}/line-items`)
      .set('Authorization', `Bearer ${otherMechanicToken}`)
      .send({ type: 'SERVICE', quantity: 1, unitPrice: 80 });

    expect(res.status).toBe(403);
    expect(res.body).toHaveProperty('error');
  });

  it('TC-LI-07: returns 400 when type is invalid', async () => {
    const res = await request(app)
      .post(`/api/work-orders/${workOrderId}/line-items`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ type: 'LABOR', quantity: 1, unitPrice: 50 });

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error');
  });

  it('TC-LI-08: returns 400 when quantity is missing', async () => {
    const res = await request(app)
      .post(`/api/work-orders/${workOrderId}/line-items`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ type: 'SERVICE', unitPrice: 50 });

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error');
  });

  it('TC-LI-09: returns 400 when unitPrice is missing', async () => {
    const res = await request(app)
      .post(`/api/work-orders/${workOrderId}/line-items`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ type: 'SERVICE', quantity: 1 });

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error');
  });

  it('TC-LI-10: returns 404 for non-existent work order', async () => {
    const res = await request(app)
      .post('/api/work-orders/non-existent-id/line-items')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ type: 'SERVICE', quantity: 1, unitPrice: 50 });

    expect(res.status).toBe(404);
    expect(res.body).toHaveProperty('error');
  });
});

// ---------------------------------------------------------------------------
// PATCH /api/work-orders/:id/line-items/:liId
// ---------------------------------------------------------------------------

describe('PATCH /api/work-orders/:id/line-items/:liId', () => {
  let lineItemId: string;

  // Add a line item before each test in this describe block
  beforeEach(async () => {
    const res = await request(app)
      .post(`/api/work-orders/${workOrderId}/line-items`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ type: 'SERVICE', quantity: 2, unitPrice: 50 });
    lineItemId = res.body.lineItems[0].id;
  });

  it('TC-LI-11: ADMIN can update quantity — recalculates totalAmount', async () => {
    const res = await request(app)
      .patch(`/api/work-orders/${workOrderId}/line-items/${lineItemId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ quantity: 3 });

    expect(res.status).toBe(200);
    // 3 * 50 = 150
    expect(res.body.totalAmount).toBe(150);
    const updated = res.body.lineItems.find((li: { id: string }) => li.id === lineItemId);
    expect(updated.quantity).toBe(3);
    expect(updated.subtotal).toBe(150);
  });

  it('TC-LI-12: ADMIN can update unitPrice — recalculates totalAmount', async () => {
    const res = await request(app)
      .patch(`/api/work-orders/${workOrderId}/line-items/${lineItemId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ unitPrice: 75 });

    expect(res.status).toBe(200);
    // 2 * 75 = 150
    expect(res.body.totalAmount).toBe(150);
    const updated = res.body.lineItems.find((li: { id: string }) => li.id === lineItemId);
    expect(updated.unitPrice).toBe(75);
    expect(updated.subtotal).toBe(150);
  });

  it('TC-LI-13: writes an AMOUNT_CHANGE AuditLog row when a line item is updated', async () => {
    // After beforeEach, we already have one AMOUNT_CHANGE log (from the POST)
    const countBefore = await testPrisma.auditLog.count({
      where: { workOrderId, action: 'AMOUNT_CHANGE' },
    });

    await request(app)
      .patch(`/api/work-orders/${workOrderId}/line-items/${lineItemId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ quantity: 5 });

    const countAfter = await testPrisma.auditLog.count({
      where: { workOrderId, action: 'AMOUNT_CHANGE' },
    });
    expect(countAfter).toBe(countBefore + 1);
  });

  it('TC-LI-14: returns 400 when no fields provided', async () => {
    const res = await request(app)
      .patch(`/api/work-orders/${workOrderId}/line-items/${lineItemId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error');
  });

  it('TC-LI-15: returns 404 for non-existent line item', async () => {
    const res = await request(app)
      .patch(`/api/work-orders/${workOrderId}/line-items/non-existent-li-id`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ quantity: 1 });

    expect(res.status).toBe(404);
    expect(res.body).toHaveProperty('error');
  });

  it('TC-LI-16: unassigned MECHANIC receives 403 on PATCH line item', async () => {
    const res = await request(app)
      .patch(`/api/work-orders/${workOrderId}/line-items/${lineItemId}`)
      .set('Authorization', `Bearer ${otherMechanicToken}`)
      .send({ quantity: 5 });

    expect(res.status).toBe(403);
  });

  it('TC-LI-17: assigned MECHANIC can update a line item', async () => {
    const res = await request(app)
      .patch(`/api/work-orders/${workOrderId}/line-items/${lineItemId}`)
      .set('Authorization', `Bearer ${assignedMechanicToken}`)
      .send({ quantity: 1 });

    expect(res.status).toBe(200);
    expect(res.body.totalAmount).toBe(50); // 1 * 50
  });
});

// ---------------------------------------------------------------------------
// DELETE /api/work-orders/:id/line-items/:liId
// ---------------------------------------------------------------------------

describe('DELETE /api/work-orders/:id/line-items/:liId', () => {
  let lineItemId: string;

  // Add a line item before each test
  beforeEach(async () => {
    const res = await request(app)
      .post(`/api/work-orders/${workOrderId}/line-items`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ type: 'SERVICE', quantity: 2, unitPrice: 60 });
    lineItemId = res.body.lineItems[0].id;
    // After POST, totalAmount should be 120
  });

  it('TC-LI-18: ADMIN can delete a line item — recalculates totalAmount', async () => {
    const res = await request(app)
      .delete(`/api/work-orders/${workOrderId}/line-items/${lineItemId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.totalAmount).toBe(0);
    expect(res.body.lineItems).toHaveLength(0);
  });

  it('TC-LI-19: writes an AMOUNT_CHANGE AuditLog row when a line item is deleted', async () => {
    const countBefore = await testPrisma.auditLog.count({
      where: { workOrderId, action: 'AMOUNT_CHANGE' },
    });

    await request(app)
      .delete(`/api/work-orders/${workOrderId}/line-items/${lineItemId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    const countAfter = await testPrisma.auditLog.count({
      where: { workOrderId, action: 'AMOUNT_CHANGE' },
    });
    expect(countAfter).toBe(countBefore + 1);
  });

  it('TC-LI-20: totalAmount is 0 after all line items are removed', async () => {
    // Add a second line item
    const res2 = await request(app)
      .post(`/api/work-orders/${workOrderId}/line-items`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ type: 'PART', quantity: 1, unitPrice: 30 });
    const lineItem2Id: string = res2.body.lineItems.find(
      (li: { id: string }) => li.id !== lineItemId,
    ).id;

    // totalAmount should be 120 + 30 = 150
    expect(res2.body.totalAmount).toBe(150);

    // Delete first item
    await request(app)
      .delete(`/api/work-orders/${workOrderId}/line-items/${lineItemId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    // Delete second item
    const finalRes = await request(app)
      .delete(`/api/work-orders/${workOrderId}/line-items/${lineItem2Id}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(finalRes.status).toBe(200);
    expect(finalRes.body.totalAmount).toBe(0);
    expect(finalRes.body.lineItems).toHaveLength(0);
  });

  it('TC-LI-21: returns 404 for non-existent line item', async () => {
    const res = await request(app)
      .delete(`/api/work-orders/${workOrderId}/line-items/non-existent-li-id`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(404);
    expect(res.body).toHaveProperty('error');
  });

  it('TC-LI-22: unassigned MECHANIC receives 403 on DELETE line item', async () => {
    const res = await request(app)
      .delete(`/api/work-orders/${workOrderId}/line-items/${lineItemId}`)
      .set('Authorization', `Bearer ${otherMechanicToken}`);

    expect(res.status).toBe(403);
  });

  it('TC-LI-23: assigned MECHANIC can delete a line item', async () => {
    const res = await request(app)
      .delete(`/api/work-orders/${workOrderId}/line-items/${lineItemId}`)
      .set('Authorization', `Bearer ${assignedMechanicToken}`);

    expect(res.status).toBe(200);
    expect(res.body.totalAmount).toBe(0);
  });
});
