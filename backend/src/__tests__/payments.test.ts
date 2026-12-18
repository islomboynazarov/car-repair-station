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

process.env.JWT_SECRET = 'test-jwt-secret-inc10-pay';

import { beforeAll, afterAll, beforeEach, describe, it, expect } from 'vitest';
import request from 'supertest';
import { setupTestDb, teardownTestDb, testPrisma } from '../test-helpers/db';
import app from '../test-helpers/app';
import { hashPassword } from '../utils/password';
import { signToken } from '../utils/jwt';

// Token holders
let adminToken:   string;
let advisorToken: string;
let mechanicToken: string;

// Seeded IDs
let adminId:   string;
let advisorId: string;
let vehicleId: string;

// ---------------------------------------------------------------------------
// Suite setup / teardown
// ---------------------------------------------------------------------------

beforeAll(async () => {
  await setupTestDb();

  // Clean up any leftovers from previous test suites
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
    data: { fullName: 'PAY Test Admin', role: 'ADMIN', hourlyRate: 0, passwordHash: adminHash },
  });
  adminId = admin.id;
  adminToken = signToken({ sub: admin.id, role: 'ADMIN' });

  const advisorHash = await hashPassword('AdvPass456!');
  const advisor = await testPrisma.employee.create({
    data: { fullName: 'PAY Test Advisor', role: 'ADVISOR', hourlyRate: 25, passwordHash: advisorHash },
  });
  advisorId = advisor.id;
  advisorToken = signToken({ sub: advisor.id, role: 'ADVISOR' });

  const mechHash = await hashPassword('MechPass789!');
  const mechanic = await testPrisma.employee.create({
    data: { fullName: 'PAY Test Mechanic', role: 'MECHANIC', hourlyRate: 20, passwordHash: mechHash },
  });
  mechanicToken = signToken({ sub: mechanic.id, role: 'MECHANIC' });

  // Create customer and vehicle
  const customer = await testPrisma.customer.create({
    data: { fullName: 'PAY Test Customer', phone: '+1-555-PAY-0001' },
  });

  const vehicle = await testPrisma.vehicle.create({
    data: {
      customerId:   customer.id,
      make:         'Honda',
      model:        'Civic',
      year:         2022,
      vin:          'PAY-TEST-VIN-00001',
      licensePlate: 'PAY001',
      mileage:      5000,
      color:        'Blue',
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

// ---------------------------------------------------------------------------
// Helper: seed a work order directly in the given state
// ---------------------------------------------------------------------------

async function seedWorkOrder(opts: {
  status: string;
  totalAmount?: number;
  paidAmount?: number;
}): Promise<string> {
  const wo = await testPrisma.workOrder.create({
    data: {
      vehicleId,
      advisorId,
      intakeDate:  new Date(),
      complaint:   'Test complaint',
      status:      opts.status as any,
      totalAmount: opts.totalAmount ?? 0,
      paidAmount:  opts.paidAmount  ?? 0,
    },
  });
  return wo.id;
}

// ---------------------------------------------------------------------------
// TC-PAY-01: POST creates Payment, increments paidAmount, writes AMOUNT_CHANGE
// ---------------------------------------------------------------------------

describe('POST /api/work-orders/:id/payments — happy path', () => {
  it('TC-PAY-01: creates Payment row, increments paidAmount, writes AMOUNT_CHANGE AuditLog', async () => {
    const woId = await seedWorkOrder({ status: 'InProgress', totalAmount: 300, paidAmount: 0 });

    // Clear audit logs for clean assertion
    await testPrisma.auditLog.deleteMany({ where: { workOrderId: woId } });

    const res = await request(app)
      .post(`/api/work-orders/${woId}/payments`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ amount: 150, method: 'CASH' });

    expect(res.status).toBe(201);
    expect(res.body).toHaveProperty('id');
    expect(res.body.workOrderId).toBe(woId);
    expect(res.body.amount).toBe(150);
    expect(res.body.method).toBe('CASH');
    expect(res.body).toHaveProperty('paidAt');

    // Verify the Payment row exists in the DB
    const payment = await testPrisma.payment.findUnique({ where: { id: res.body.id } });
    expect(payment).not.toBeNull();
    expect(payment!.amount).toBe(150);

    // Verify WorkOrder.paidAmount was incremented
    const updated = await testPrisma.workOrder.findUnique({ where: { id: woId } });
    expect(updated!.paidAmount).toBe(150);

    // Verify AMOUNT_CHANGE AuditLog was written
    const logs = await testPrisma.auditLog.findMany({
      where: { workOrderId: woId, action: 'AMOUNT_CHANGE' },
    });
    expect(logs).toHaveLength(1);
    expect(logs[0].fromValue).toBe('0');
    expect(logs[0].toValue).toBe('150');
    expect(logs[0].actorId).toBe(adminId);
  });
});

// ---------------------------------------------------------------------------
// TC-PAY-02: GET returns all payment records
// ---------------------------------------------------------------------------

describe('GET /api/work-orders/:id/payments', () => {
  it('TC-PAY-02: returns all payment records for the work order', async () => {
    const woId = await seedWorkOrder({ status: 'InProgress', totalAmount: 400, paidAmount: 0 });

    // Record two payments
    await request(app)
      .post(`/api/work-orders/${woId}/payments`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ amount: 100, method: 'CARD' });

    await request(app)
      .post(`/api/work-orders/${woId}/payments`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ amount: 200, method: 'CASH' });

    const res = await request(app)
      .get(`/api/work-orders/${woId}/payments`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body).toHaveLength(2);

    const amounts = res.body.map((p: { amount: number }) => p.amount).sort();
    expect(amounts).toEqual([100, 200]);
  });

  it('TC-PAY-02b: GET returns empty array when no payments recorded', async () => {
    const woId = await seedWorkOrder({ status: 'Appointment' });

    const res = await request(app)
      .get(`/api/work-orders/${woId}/payments`)
      .set('Authorization', `Bearer ${advisorToken}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// TC-PAY-03: After payments summing to totalAmount, transition to Paid succeeds
// ---------------------------------------------------------------------------

describe('Payment → Paid transition', () => {
  it('TC-PAY-03: after payments summing to totalAmount, PATCH status to Paid returns 200', async () => {
    // Create a WO in Ready state with totalAmount = 200
    const woId = await seedWorkOrder({ status: 'Ready', totalAmount: 200, paidAmount: 0 });

    // Record payment of 200 (paidAmount becomes 200 == totalAmount)
    const payRes = await request(app)
      .post(`/api/work-orders/${woId}/payments`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ amount: 200, method: 'TRANSFER' });

    expect(payRes.status).toBe(201);

    // Now transition to Paid
    const statusRes = await request(app)
      .patch(`/api/work-orders/${woId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'Paid' });

    expect(statusRes.status).toBe(200);
    expect(statusRes.body.status).toBe('Paid');
  });

  it('TC-PAY-03b: split payments summing to totalAmount allow transition to Paid', async () => {
    // Create a WO in Ready state with totalAmount = 300
    const woId = await seedWorkOrder({ status: 'Ready', totalAmount: 300, paidAmount: 0 });

    // Record two partial payments: 100 + 200
    await request(app)
      .post(`/api/work-orders/${woId}/payments`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ amount: 100, method: 'CASH' });

    await request(app)
      .post(`/api/work-orders/${woId}/payments`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ amount: 200, method: 'CARD' });

    // Verify paidAmount is now 300
    const wo = await testPrisma.workOrder.findUnique({ where: { id: woId } });
    expect(wo!.paidAmount).toBe(300);

    // Transition to Paid
    const statusRes = await request(app)
      .patch(`/api/work-orders/${woId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'Paid' });

    expect(statusRes.status).toBe(200);
    expect(statusRes.body.status).toBe('Paid');
  });
});

// ---------------------------------------------------------------------------
// TC-PAY-04: POST on Closed work order returns 409
// ---------------------------------------------------------------------------

describe('POST payment on Closed work order', () => {
  it('TC-PAY-04: returns 409 when recording payment on a Closed work order', async () => {
    const woId = await seedWorkOrder({ status: 'Closed', totalAmount: 100, paidAmount: 100 });

    const res = await request(app)
      .post(`/api/work-orders/${woId}/payments`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ amount: 50, method: 'CASH' });

    expect(res.status).toBe(409);
    expect(res.body).toHaveProperty('error');
  });
});

// ---------------------------------------------------------------------------
// TC-PAY-05: MECHANIC token returns 403
// ---------------------------------------------------------------------------

describe('MECHANIC RBAC', () => {
  it('TC-PAY-05: MECHANIC token cannot record a payment — returns 403', async () => {
    const woId = await seedWorkOrder({ status: 'InProgress', totalAmount: 100, paidAmount: 0 });

    const res = await request(app)
      .post(`/api/work-orders/${woId}/payments`)
      .set('Authorization', `Bearer ${mechanicToken}`)
      .send({ amount: 100, method: 'CASH' });

    expect(res.status).toBe(403);
    expect(res.body).toHaveProperty('error');
  });
});

// ---------------------------------------------------------------------------
// TC-PAY-06, TC-PAY-07: Invalid amount values return 400
// ---------------------------------------------------------------------------

describe('POST payment — invalid amount validation', () => {
  it('TC-PAY-06: amount: 0 returns 400', async () => {
    const woId = await seedWorkOrder({ status: 'InProgress', totalAmount: 100, paidAmount: 0 });

    const res = await request(app)
      .post(`/api/work-orders/${woId}/payments`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ amount: 0, method: 'CASH' });

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error');
  });

  it('TC-PAY-07: amount: -1 returns 400', async () => {
    const woId = await seedWorkOrder({ status: 'InProgress', totalAmount: 100, paidAmount: 0 });

    const res = await request(app)
      .post(`/api/work-orders/${woId}/payments`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ amount: -1, method: 'CASH' });

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error');
  });

  it('TC-PAY-06b: amount: -100 returns 400', async () => {
    const woId = await seedWorkOrder({ status: 'InProgress', totalAmount: 100, paidAmount: 0 });

    const res = await request(app)
      .post(`/api/work-orders/${woId}/payments`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ amount: -100, method: 'CARD' });

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error');
  });

  it('TC-PAY-06c: missing amount returns 400', async () => {
    const woId = await seedWorkOrder({ status: 'InProgress', totalAmount: 100, paidAmount: 0 });

    const res = await request(app)
      .post(`/api/work-orders/${woId}/payments`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ method: 'CASH' });

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error');
  });
});

// ---------------------------------------------------------------------------
// TC-PAY-08: 401 without authentication token
// ---------------------------------------------------------------------------

describe('Authentication guard', () => {
  it('TC-PAY-08: returns 401 without authentication token', async () => {
    const woId = await seedWorkOrder({ status: 'InProgress', totalAmount: 100, paidAmount: 0 });

    const res = await request(app)
      .post(`/api/work-orders/${woId}/payments`)
      .send({ amount: 50, method: 'CASH' });

    expect(res.status).toBe(401);
  });
});

// ---------------------------------------------------------------------------
// TC-PAY-09: 404 for unknown work order id
// ---------------------------------------------------------------------------

describe('POST payment — 404 for unknown work order', () => {
  it('TC-PAY-09: returns 404 for unknown work order id', async () => {
    const res = await request(app)
      .post('/api/work-orders/non-existent-wo-id-pay/payments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ amount: 50, method: 'CASH' });

    expect(res.status).toBe(404);
    expect(res.body).toHaveProperty('error');
  });
});

// ---------------------------------------------------------------------------
// TC-PAY-10: Multiple payments accumulate paidAmount
// ---------------------------------------------------------------------------

describe('Payment accumulation', () => {
  it('TC-PAY-10: multiple payments accumulate paidAmount (do not replace it)', async () => {
    const woId = await seedWorkOrder({ status: 'InProgress', totalAmount: 600, paidAmount: 0 });

    // First payment
    await request(app)
      .post(`/api/work-orders/${woId}/payments`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ amount: 200, method: 'CASH' });

    // Verify paidAmount after first payment
    const afterFirst = await testPrisma.workOrder.findUnique({ where: { id: woId } });
    expect(afterFirst!.paidAmount).toBe(200);

    // Second payment
    await request(app)
      .post(`/api/work-orders/${woId}/payments`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ amount: 150, method: 'CARD' });

    // Verify paidAmount accumulated (not replaced)
    const afterSecond = await testPrisma.workOrder.findUnique({ where: { id: woId } });
    expect(afterSecond!.paidAmount).toBe(350);

    // Third payment
    await request(app)
      .post(`/api/work-orders/${woId}/payments`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ amount: 250, method: 'TRANSFER' });

    // Verify final paidAmount
    const afterThird = await testPrisma.workOrder.findUnique({ where: { id: woId } });
    expect(afterThird!.paidAmount).toBe(600);
  });
});

// ---------------------------------------------------------------------------
// ADVISOR can record payment
// ---------------------------------------------------------------------------

describe('ADVISOR can record payment', () => {
  it('ADVISOR token can record a payment and returns 201', async () => {
    const woId = await seedWorkOrder({ status: 'InProgress', totalAmount: 50, paidAmount: 0 });

    const res = await request(app)
      .post(`/api/work-orders/${woId}/payments`)
      .set('Authorization', `Bearer ${advisorToken}`)
      .send({ amount: 50, method: 'CASH' });

    expect(res.status).toBe(201);
    expect(res.body.amount).toBe(50);
  });
});

// ---------------------------------------------------------------------------
// TC-PAY-11: POST on Cancelled work order returns 409
// ---------------------------------------------------------------------------

describe('POST payment on Cancelled work order', () => {
  it('TC-PAY-11: returns 409 when recording payment on a Cancelled work order', async () => {
    const woId = await seedWorkOrder({ status: 'Cancelled', totalAmount: 100, paidAmount: 0 });

    const res = await request(app)
      .post(`/api/work-orders/${woId}/payments`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ amount: 50, method: 'CASH' });

    expect(res.status).toBe(409);
    expect(res.body).toHaveProperty('error');
  });
});

// ---------------------------------------------------------------------------
// TC-PAY-12: Overpayment — blocked by guard (returns 400)
// ---------------------------------------------------------------------------

describe('POST payment — overpayment behavior', () => {
  it('TC-PAY-12: paying more than totalAmount is rejected with 400', async () => {
    const woId = await seedWorkOrder({ status: 'InProgress', totalAmount: 100, paidAmount: 0 });

    // Record 150 against a 100 total — should be blocked by overpayment guard
    const res = await request(app)
      .post(`/api/work-orders/${woId}/payments`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ amount: 150, method: 'CASH' });

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error');

    // paidAmount should remain 0 (payment was rejected)
    const wo = await testPrisma.workOrder.findUnique({ where: { id: woId } });
    expect(wo!.paidAmount).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// TC-PAY-13: AMOUNT_CHANGE AuditLog fromValue/toValue match paidAmount delta
// ---------------------------------------------------------------------------

describe('POST payment — AMOUNT_CHANGE AuditLog details', () => {
  it('TC-PAY-13: AuditLog fromValue and toValue reflect paidAmount before and after payment', async () => {
    const woId = await seedWorkOrder({ status: 'InProgress', totalAmount: 400, paidAmount: 100 });
    await testPrisma.auditLog.deleteMany({ where: { workOrderId: woId } });

    await request(app)
      .post(`/api/work-orders/${woId}/payments`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ amount: 150, method: 'CARD' });

    const logs = await testPrisma.auditLog.findMany({
      where: { workOrderId: woId, action: 'AMOUNT_CHANGE' },
    });
    expect(logs).toHaveLength(1);
    expect(logs[0].fromValue).toBe('100');
    expect(logs[0].toValue).toBe('250');
  });
});
