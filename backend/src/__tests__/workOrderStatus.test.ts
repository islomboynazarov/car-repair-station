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

process.env.JWT_SECRET = 'test-jwt-secret-inc09-ws';

import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import request from 'supertest';
import { setupTestDb, teardownTestDb, testPrisma } from '../test-helpers/db';
import app from '../test-helpers/app';
import { hashPassword } from '../utils/password';
import { signToken } from '../utils/jwt';

// Token holders
let adminToken:    string;
let advisorToken:  string;
let mechanic1Token: string;  // assigned mechanic
let mechanic2Token: string;  // different mechanic

// Seeded IDs
let adminId:    string;
let advisorId:  string;
let mechanic1Id: string;
let mechanic2Id: string;
let vehicleId:  string;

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
    data: { fullName: 'WS Test Admin', role: 'ADMIN', hourlyRate: 0, passwordHash: adminHash },
  });
  adminId = admin.id;
  adminToken = signToken({ sub: admin.id, role: 'ADMIN' });

  const advisorHash = await hashPassword('AdvPass456!');
  const advisor = await testPrisma.employee.create({
    data: { fullName: 'WS Test Advisor', role: 'ADVISOR', hourlyRate: 25, passwordHash: advisorHash },
  });
  advisorId = advisor.id;
  advisorToken = signToken({ sub: advisor.id, role: 'ADVISOR' });

  const mech1Hash = await hashPassword('Mech1Pass123!');
  const mechanic1 = await testPrisma.employee.create({
    data: { fullName: 'WS Test Mechanic 1', role: 'MECHANIC', hourlyRate: 20, passwordHash: mech1Hash },
  });
  mechanic1Id = mechanic1.id;
  mechanic1Token = signToken({ sub: mechanic1.id, role: 'MECHANIC' });

  const mech2Hash = await hashPassword('Mech2Pass456!');
  const mechanic2 = await testPrisma.employee.create({
    data: { fullName: 'WS Test Mechanic 2', role: 'MECHANIC', hourlyRate: 20, passwordHash: mech2Hash },
  });
  mechanic2Id = mechanic2.id;
  mechanic2Token = signToken({ sub: mechanic2.id, role: 'MECHANIC' });

  // Create customer and vehicle
  const customer = await testPrisma.customer.create({
    data: { fullName: 'WS Test Customer', phone: '+1-555-WS-0001' },
  });

  const vehicle = await testPrisma.vehicle.create({
    data: {
      customerId:   customer.id,
      make:         'Toyota',
      model:        'Camry',
      year:         2023,
      vin:          'WS-TEST-VIN-00001',
      licensePlate: 'WS001',
      mileage:      10000,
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

// ---------------------------------------------------------------------------
// Helper: seed a work order directly in the given state
// ---------------------------------------------------------------------------

async function seedWorkOrder(opts: {
  status: string;
  totalAmount?: number;
  paidAmount?: number;
  mechanicId?: string;
}): Promise<string> {
  const wo = await testPrisma.workOrder.create({
    data: {
      vehicleId,
      advisorId,
      mechanicId:  opts.mechanicId ?? mechanic1Id,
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
// Happy-path forward transitions
// ---------------------------------------------------------------------------

describe('PATCH /api/work-orders/:id/status — forward transitions', () => {
  it('TC-WS-01: Appointment → WorkOrder returns 200 and writes STATUS_CHANGE AuditLog', async () => {
    const woId = await seedWorkOrder({ status: 'Appointment' });

    // Clear any existing audit logs for this work order
    await testPrisma.auditLog.deleteMany({ where: { workOrderId: woId } });

    const res = await request(app)
      .patch(`/api/work-orders/${woId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'WorkOrder' });

    expect(res.status).toBe(200);
    expect(res.body.id).toBe(woId);
    expect(res.body.status).toBe('WorkOrder');

    // Verify AuditLog entry was created
    const logs = await testPrisma.auditLog.findMany({
      where: { workOrderId: woId, action: 'STATUS_CHANGE' },
    });
    expect(logs).toHaveLength(1);
    expect(logs[0].fromValue).toBe('Appointment');
    expect(logs[0].toValue).toBe('WorkOrder');
    expect(logs[0].actorId).toBe(adminId);
  });

  it('TC-WS-02: WorkOrder → InProgress returns 200', async () => {
    const woId = await seedWorkOrder({ status: 'WorkOrder' });

    const res = await request(app)
      .patch(`/api/work-orders/${woId}/status`)
      .set('Authorization', `Bearer ${advisorToken}`)
      .send({ status: 'InProgress' });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('InProgress');
  });

  it('TC-WS-15: Appointment → Cancelled with cancelReason returns 200', async () => {
    const woId = await seedWorkOrder({ status: 'Appointment' });

    const res = await request(app)
      .patch(`/api/work-orders/${woId}/status`)
      .set('Authorization', `Bearer ${advisorToken}`)
      .send({ status: 'Cancelled', cancelReason: 'Customer no-show' });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('Cancelled');
  });

  it('TC-WS-16: OnHold → InProgress (resume) is a forward transition, returns 200', async () => {
    const woId = await seedWorkOrder({ status: 'OnHold' });

    const res = await request(app)
      .patch(`/api/work-orders/${woId}/status`)
      .set('Authorization', `Bearer ${advisorToken}`)
      .send({ status: 'InProgress' });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('InProgress');
  });
});

// ---------------------------------------------------------------------------
// Guard / rejection tests
// ---------------------------------------------------------------------------

describe('PATCH /api/work-orders/:id/status — guard failures (409)', () => {
  it('TC-WS-03: Appointment → InProgress (skip) returns 409', async () => {
    const woId = await seedWorkOrder({ status: 'Appointment' });

    const res = await request(app)
      .patch(`/api/work-orders/${woId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'InProgress' });

    expect(res.status).toBe(409);
    expect(res.body).toHaveProperty('error');
  });

  it('TC-WS-04: InProgress → Cancelled returns 409 (cancel blocked at/after InProgress)', async () => {
    const woId = await seedWorkOrder({ status: 'InProgress' });

    const res = await request(app)
      .patch(`/api/work-orders/${woId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'Cancelled', cancelReason: 'Trying to cancel' });

    expect(res.status).toBe(409);
    expect(res.body).toHaveProperty('error');
  });

  it('TC-WS-06: Ready → Paid when totalAmount != paidAmount returns 409', async () => {
    const woId = await seedWorkOrder({ status: 'Ready', totalAmount: 500, paidAmount: 400 });

    const res = await request(app)
      .patch(`/api/work-orders/${woId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'Paid' });

    expect(res.status).toBe(409);
    expect(res.body).toHaveProperty('error');
  });

  it('TC-WS-10: Closed → any transition returns 409 (terminal state)', async () => {
    const woId = await seedWorkOrder({ status: 'Closed' });

    const res = await request(app)
      .patch(`/api/work-orders/${woId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'Paid', reason: 'trying to reopen' });

    expect(res.status).toBe(409);
    expect(res.body).toHaveProperty('error');
    expect(res.body.error).toMatch(/terminal/i);
  });
});

describe('PATCH /api/work-orders/:id/status — guard failures (400)', () => {
  it('TC-WS-05: Appointment → Cancelled without cancelReason returns 400', async () => {
    const woId = await seedWorkOrder({ status: 'Appointment' });

    const res = await request(app)
      .patch(`/api/work-orders/${woId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'Cancelled' });

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error');
  });

  it('TC-WS-13: missing or invalid status returns 400', async () => {
    const woId = await seedWorkOrder({ status: 'Appointment' });

    // Missing status
    const res1 = await request(app)
      .patch(`/api/work-orders/${woId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    expect(res1.status).toBe(400);
    expect(res1.body).toHaveProperty('error');

    // Invalid status value
    const res2 = await request(app)
      .patch(`/api/work-orders/${woId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'FakeStatus' });
    expect(res2.status).toBe(400);
    expect(res2.body).toHaveProperty('error');
  });
});

// ---------------------------------------------------------------------------
// Rollback tests
// ---------------------------------------------------------------------------

describe('PATCH /api/work-orders/:id/status — rollbacks', () => {
  it('TC-WS-07: ADVISOR attempting a rollback (backward transition) returns 403', async () => {
    const woId = await seedWorkOrder({ status: 'InProgress' });

    const res = await request(app)
      .patch(`/api/work-orders/${woId}/status`)
      .set('Authorization', `Bearer ${advisorToken}`)
      .send({ status: 'WorkOrder', reason: 'advisor trying to roll back' });

    expect(res.status).toBe(403);
    expect(res.body).toHaveProperty('error');
  });

  it('TC-WS-08: ADMIN rollback with reason returns 200 and writes ROLLBACK AuditLog', async () => {
    const woId = await seedWorkOrder({ status: 'InProgress' });

    // Clear any existing audit logs for this work order
    await testPrisma.auditLog.deleteMany({ where: { workOrderId: woId } });

    const res = await request(app)
      .patch(`/api/work-orders/${woId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'WorkOrder', reason: 'Admin correction required' });

    expect(res.status).toBe(200);
    expect(res.body.id).toBe(woId);
    expect(res.body.status).toBe('WorkOrder');

    // Verify AuditLog entry with action ROLLBACK was created
    const logs = await testPrisma.auditLog.findMany({
      where: { workOrderId: woId, action: 'ROLLBACK' },
    });
    expect(logs).toHaveLength(1);
    expect(logs[0].fromValue).toBe('InProgress');
    expect(logs[0].toValue).toBe('WorkOrder');
    expect(logs[0].actorId).toBe(adminId);
    expect(logs[0].reason).toBe('Admin correction required');
  });

  it('TC-WS-09: ADMIN rollback without reason returns 400', async () => {
    const woId = await seedWorkOrder({ status: 'InProgress' });

    const res = await request(app)
      .patch(`/api/work-orders/${woId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'WorkOrder' });

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error');
  });
});

// ---------------------------------------------------------------------------
// MECHANIC RBAC tests
// ---------------------------------------------------------------------------

describe('PATCH /api/work-orders/:id/status — MECHANIC RBAC', () => {
  it('TC-WS-11a: MECHANIC can transition their assigned WO from WorkOrder to InProgress', async () => {
    // Create WO assigned to mechanic1
    const woId = await seedWorkOrder({ status: 'WorkOrder', mechanicId: mechanic1Id });

    const res = await request(app)
      .patch(`/api/work-orders/${woId}/status`)
      .set('Authorization', `Bearer ${mechanic1Token}`)
      .send({ status: 'InProgress' });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('InProgress');
  });

  it('TC-WS-11b: MECHANIC targeting another mechanic\'s WO receives 403', async () => {
    // Create WO assigned to mechanic1 (not mechanic2)
    const woId = await seedWorkOrder({ status: 'WorkOrder', mechanicId: mechanic1Id });

    const res = await request(app)
      .patch(`/api/work-orders/${woId}/status`)
      .set('Authorization', `Bearer ${mechanic2Token}`)
      .send({ status: 'InProgress' });

    expect(res.status).toBe(403);
    expect(res.body).toHaveProperty('error');
  });
});

// ---------------------------------------------------------------------------
// 404 / 401 tests
// ---------------------------------------------------------------------------

describe('PATCH /api/work-orders/:id/status — 404 and 401', () => {
  it('TC-WS-12: returns 404 for unknown work order id', async () => {
    const res = await request(app)
      .patch('/api/work-orders/non-existent-wo-id-99/status')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'WorkOrder' });

    expect(res.status).toBe(404);
    expect(res.body).toHaveProperty('error');
  });

  it('TC-WS-14: returns 401 without authentication token', async () => {
    const woId = await seedWorkOrder({ status: 'Appointment' });

    const res = await request(app)
      .patch(`/api/work-orders/${woId}/status`)
      .send({ status: 'WorkOrder' });

    expect(res.status).toBe(401);
  });
});

// ---------------------------------------------------------------------------
// cancelReason persisted when WorkOrder is cancelled
// ---------------------------------------------------------------------------

describe('PATCH /api/work-orders/:id/status — cancelReason stored', () => {
  it('TC-WS-17: cancelReason is persisted in the work order record when cancelled', async () => {
    const woId = await seedWorkOrder({ status: 'Appointment' });

    const res = await request(app)
      .patch(`/api/work-orders/${woId}/status`)
      .set('Authorization', `Bearer ${advisorToken}`)
      .send({ status: 'Cancelled', cancelReason: 'Customer changed their mind' });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('Cancelled');
    expect(res.body.cancelReason).toBe('Customer changed their mind');

    // Verify persisted in DB
    const inDb = await testPrisma.workOrder.findUnique({ where: { id: woId } });
    expect(inDb!.cancelReason).toBe('Customer changed their mind');
  });

  it('TC-WS-18: STATUS_CHANGE AuditLog is written when transitioning to Cancelled', async () => {
    const woId = await seedWorkOrder({ status: 'WorkOrder' });
    await testPrisma.auditLog.deleteMany({ where: { workOrderId: woId } });

    await request(app)
      .patch(`/api/work-orders/${woId}/status`)
      .set('Authorization', `Bearer ${advisorToken}`)
      .send({ status: 'Cancelled', cancelReason: 'No parts available' });

    const logs = await testPrisma.auditLog.findMany({
      where: { workOrderId: woId, action: 'STATUS_CHANGE' },
    });
    expect(logs).toHaveLength(1);
    expect(logs[0].fromValue).toBe('WorkOrder');
    expect(logs[0].toValue).toBe('Cancelled');
  });
});

// ---------------------------------------------------------------------------
// STATUS_CHANGE AuditLog when transitioning to Closed
// ---------------------------------------------------------------------------

describe('PATCH /api/work-orders/:id/status — Closed AuditLog', () => {
  it('TC-WS-19: STATUS_CHANGE AuditLog is written when transitioning to Closed', async () => {
    const woId = await seedWorkOrder({ status: 'Paid', totalAmount: 0, paidAmount: 0 });
    await testPrisma.auditLog.deleteMany({ where: { workOrderId: woId } });

    const res = await request(app)
      .patch(`/api/work-orders/${woId}/status`)
      .set('Authorization', `Bearer ${advisorToken}`)
      .send({ status: 'Closed' });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('Closed');

    const logs = await testPrisma.auditLog.findMany({
      where: { workOrderId: woId, action: 'STATUS_CHANGE' },
    });
    expect(logs).toHaveLength(1);
    expect(logs[0].fromValue).toBe('Paid');
    expect(logs[0].toValue).toBe('Closed');
    expect(logs[0].actorId).toBe(advisorId);
  });
});

// ---------------------------------------------------------------------------
// InProgress → OnHold → InProgress cycle in integration
// ---------------------------------------------------------------------------

describe('PATCH /api/work-orders/:id/status — OnHold cycle', () => {
  it('TC-WS-20: InProgress → OnHold → InProgress cycle succeeds and writes two AuditLog entries', async () => {
    const woId = await seedWorkOrder({ status: 'InProgress' });
    await testPrisma.auditLog.deleteMany({ where: { workOrderId: woId } });

    // First: InProgress → OnHold
    const holdRes = await request(app)
      .patch(`/api/work-orders/${woId}/status`)
      .set('Authorization', `Bearer ${advisorToken}`)
      .send({ status: 'OnHold' });

    expect(holdRes.status).toBe(200);
    expect(holdRes.body.status).toBe('OnHold');

    // Second: OnHold → InProgress (resume)
    const resumeRes = await request(app)
      .patch(`/api/work-orders/${woId}/status`)
      .set('Authorization', `Bearer ${advisorToken}`)
      .send({ status: 'InProgress' });

    expect(resumeRes.status).toBe(200);
    expect(resumeRes.body.status).toBe('InProgress');

    // Two STATUS_CHANGE entries written
    const logs = await testPrisma.auditLog.findMany({
      where: { workOrderId: woId, action: 'STATUS_CHANGE' },
    });
    expect(logs).toHaveLength(2);
  });

  it('TC-WS-21: OnHold → Cancelled is blocked at the API level (409)', async () => {
    const woId = await seedWorkOrder({ status: 'OnHold' });

    const res = await request(app)
      .patch(`/api/work-orders/${woId}/status`)
      .set('Authorization', `Bearer ${advisorToken}`)
      .send({ status: 'Cancelled', cancelReason: 'OnHold cancel attempt' });

    expect(res.status).toBe(409);
    expect(res.body).toHaveProperty('error');
  });
});

// ---------------------------------------------------------------------------
// Full lifecycle happy path
// ---------------------------------------------------------------------------

describe('PATCH /api/work-orders/:id/status — full lifecycle Appointment → Closed', () => {
  it('TC-WS-22: full lifecycle Appointment → WorkOrder → InProgress → Ready → Paid → Closed succeeds', async () => {
    const woId = await seedWorkOrder({ status: 'Appointment' });

    // Appointment → WorkOrder
    let res = await request(app)
      .patch(`/api/work-orders/${woId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'WorkOrder' });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('WorkOrder');

    // WorkOrder → InProgress
    res = await request(app)
      .patch(`/api/work-orders/${woId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'InProgress' });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('InProgress');

    // InProgress → Ready
    res = await request(app)
      .patch(`/api/work-orders/${woId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'Ready' });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('Ready');

    // Ready → Paid (totalAmount == 0, paidAmount == 0 → allowed)
    res = await request(app)
      .patch(`/api/work-orders/${woId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'Paid' });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('Paid');

    // Paid → Closed
    res = await request(app)
      .patch(`/api/work-orders/${woId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'Closed' });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('Closed');
  });
});
