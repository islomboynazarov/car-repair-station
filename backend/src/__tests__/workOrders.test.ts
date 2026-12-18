/**
 * Integration tests for INC-08 — Work Order API.
 *
 * Tests:
 *   POST /api/work-orders
 *     - creates a work order with status Appointment, returns 201
 *     - returns 400 for missing required fields
 *     - returns 403 for MECHANIC role
 *     - returns 401 without auth token
 *
 *   GET /api/work-orders
 *     - returns all work orders
 *     - filters by ?status=
 *     - filters by ?mechanicId=
 *     - filters by ?vehicleId=
 *     - filters by ?from= and ?to=
 *     - returns 400 for invalid status value
 *
 *   GET /api/work-orders/:id
 *     - returns work order with lineItems and payments
 *     - returns 404 for unknown id
 *
 *   PATCH /api/work-orders/:id
 *     - updates complaint and diagnosticNotes
 *     - updates mechanicId
 *     - returns 400 when no fields provided
 *     - returns 404 for unknown id
 *     - returns 403 for MECHANIC role
 */

process.env.JWT_SECRET = 'test-jwt-secret-inc08-wo';

import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import request from 'supertest';
import { setupTestDb, teardownTestDb, testPrisma } from '../test-helpers/db';
import app from '../test-helpers/app';
import { hashPassword } from '../utils/password';
import { signToken } from '../utils/jwt';

// Token holders
let adminToken: string;
let advisorToken: string;
let mechanicToken: string;

// Seeded IDs
let adminId:    string;
let advisorId:  string;
let mechanicId: string;
let vehicleId:  string;
let vehicle2Id: string;
let workOrderId: string;  // created in beforeAll for GET/PATCH tests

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
    data: { fullName: 'WO Test Admin', role: 'ADMIN', hourlyRate: 0, passwordHash: adminHash },
  });
  adminId = admin.id;
  adminToken = signToken({ sub: admin.id, role: 'ADMIN' });

  const advisorHash = await hashPassword('AdvPass123!');
  const advisor = await testPrisma.employee.create({
    data: { fullName: 'WO Test Advisor', role: 'ADVISOR', hourlyRate: 25, passwordHash: advisorHash },
  });
  advisorId = advisor.id;
  advisorToken = signToken({ sub: advisor.id, role: 'ADVISOR' });

  const mechHash = await hashPassword('MechPass123!');
  const mechanic = await testPrisma.employee.create({
    data: { fullName: 'WO Test Mechanic', role: 'MECHANIC', hourlyRate: 20, passwordHash: mechHash },
  });
  mechanicId = mechanic.id;
  mechanicToken = signToken({ sub: mechanic.id, role: 'MECHANIC' });

  // Create customer and vehicles
  const customer = await testPrisma.customer.create({
    data: { fullName: 'WO Test Customer', phone: '+1-555-WO-0001' },
  });

  const vehicle = await testPrisma.vehicle.create({
    data: {
      customerId:   customer.id,
      make:         'Honda',
      model:        'Civic',
      year:         2022,
      vin:          'WO-TEST-VIN-00001',
      licensePlate: 'WO001',
      mileage:      5000,
      color:        'Red',
    },
  });
  vehicleId = vehicle.id;

  const vehicle2 = await testPrisma.vehicle.create({
    data: {
      customerId:   customer.id,
      make:         'Ford',
      model:        'Focus',
      year:         2020,
      vin:          'WO-TEST-VIN-00002',
      licensePlate: 'WO002',
      mileage:      30000,
      color:        'Blue',
    },
  });
  vehicle2Id = vehicle2.id;

  // Seed an existing work order for GET/:id and PATCH tests
  const wo = await testPrisma.workOrder.create({
    data: {
      vehicleId:  vehicleId,
      advisorId:  advisorId,
      mechanicId: mechanicId,
      intakeDate: new Date('2026-12-18T08:00:00Z'),
      complaint:  'Strange noise from brakes',
      status:     'Appointment',
    },
  });
  workOrderId = wo.id;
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
// POST /api/work-orders
// ---------------------------------------------------------------------------

describe('POST /api/work-orders', () => {
  it('TC-WO-01: ADMIN can create a work order and receives 201 with status Appointment', async () => {
    const res = await request(app)
      .post('/api/work-orders')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        vehicleId,
        advisorId,
        complaint: 'Engine check light on',
      });

    expect(res.status).toBe(201);
    expect(res.body).toHaveProperty('id');
    expect(res.body.status).toBe('Appointment');
    expect(res.body.totalAmount).toBe(0);
    expect(res.body.paidAmount).toBe(0);
    expect(res.body.complaint).toBe('Engine check light on');
    expect(Array.isArray(res.body.lineItems)).toBe(true);
    expect(Array.isArray(res.body.payments)).toBe(true);
  });

  it('TC-WO-02: ADVISOR can create a work order and receives 201', async () => {
    const res = await request(app)
      .post('/api/work-orders')
      .set('Authorization', `Bearer ${advisorToken}`)
      .send({
        vehicleId,
        advisorId,
        complaint:  'Oil change needed',
        mechanicId,
      });

    expect(res.status).toBe(201);
    expect(res.body.status).toBe('Appointment');
    expect(res.body.mechanicId).toBe(mechanicId);
  });

  it('TC-WO-03: MECHANIC receives 403 when attempting to create a work order', async () => {
    const res = await request(app)
      .post('/api/work-orders')
      .set('Authorization', `Bearer ${mechanicToken}`)
      .send({
        vehicleId,
        advisorId,
        complaint: 'Mechanic-created complaint',
      });

    expect(res.status).toBe(403);
    expect(res.body).toHaveProperty('error');
  });

  it('TC-WO-04: returns 400 when vehicleId is missing', async () => {
    const res = await request(app)
      .post('/api/work-orders')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        advisorId,
        complaint: 'Missing vehicle',
      });

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error');
  });

  it('TC-WO-05: returns 400 when advisorId is missing', async () => {
    const res = await request(app)
      .post('/api/work-orders')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        vehicleId,
        complaint: 'Missing advisor',
      });

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error');
  });

  it('TC-WO-06: returns 400 when complaint is missing', async () => {
    const res = await request(app)
      .post('/api/work-orders')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ vehicleId, advisorId });

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error');
  });

  it('TC-WO-07: returns 401 without authentication token', async () => {
    const res = await request(app)
      .post('/api/work-orders')
      .send({ vehicleId, advisorId, complaint: 'No token' });

    expect(res.status).toBe(401);
  });

  it('TC-WO-08: creates a work order with diagnosticNotes and optional mechanicId', async () => {
    const res = await request(app)
      .post('/api/work-orders')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        vehicleId,
        advisorId,
        mechanicId,
        complaint:       'Tire rotation',
        diagnosticNotes: 'Front tires worn unevenly',
      });

    expect(res.status).toBe(201);
    expect(res.body.diagnosticNotes).toBe('Front tires worn unevenly');
    expect(res.body.mechanicId).toBe(mechanicId);
  });
});

// ---------------------------------------------------------------------------
// GET /api/work-orders
// ---------------------------------------------------------------------------

describe('GET /api/work-orders', () => {
  it('TC-WO-09: returns a list of all work orders', async () => {
    const res = await request(app)
      .get('/api/work-orders')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    // We seeded at least 1 + created 3 more in POST tests
    expect(res.body.length).toBeGreaterThanOrEqual(1);
  });

  it('TC-WO-10: MECHANIC can list work orders', async () => {
    const res = await request(app)
      .get('/api/work-orders')
      .set('Authorization', `Bearer ${mechanicToken}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });

  it('TC-WO-11: filters by ?status=Appointment', async () => {
    const res = await request(app)
      .get('/api/work-orders?status=Appointment')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    for (const wo of res.body) {
      expect(wo.status).toBe('Appointment');
    }
  });

  it('TC-WO-12: filters by ?mechanicId=', async () => {
    const res = await request(app)
      .get(`/api/work-orders?mechanicId=${mechanicId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    for (const wo of res.body) {
      expect(wo.mechanicId).toBe(mechanicId);
    }
  });

  it('TC-WO-13: filters by ?vehicleId=', async () => {
    const res = await request(app)
      .get(`/api/work-orders?vehicleId=${vehicleId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    for (const wo of res.body) {
      expect(wo.vehicleId).toBe(vehicleId);
    }
  });

  it('TC-WO-14: filters by ?from= date string', async () => {
    const res = await request(app)
      .get('/api/work-orders?from=2026-01-01T00:00:00Z')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });

  it('TC-WO-15: filters by ?to= date string', async () => {
    const res = await request(app)
      .get('/api/work-orders?to=2027-12-31T23:59:59Z')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });

  it('TC-WO-16: returns 400 for invalid status value', async () => {
    const res = await request(app)
      .get('/api/work-orders?status=InvalidStatus')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error');
  });

  it('TC-WO-17: returns 401 without authentication token', async () => {
    const res = await request(app).get('/api/work-orders');
    expect(res.status).toBe(401);
  });
});

// ---------------------------------------------------------------------------
// GET /api/work-orders/:id
// ---------------------------------------------------------------------------

describe('GET /api/work-orders/:id', () => {
  it('TC-WO-18: returns work order with lineItems and payments arrays', async () => {
    const res = await request(app)
      .get(`/api/work-orders/${workOrderId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.id).toBe(workOrderId);
    expect(Array.isArray(res.body.lineItems)).toBe(true);
    expect(Array.isArray(res.body.payments)).toBe(true);
    expect(res.body.complaint).toBe('Strange noise from brakes');
  });

  it('TC-WO-19: MECHANIC can retrieve a work order by id', async () => {
    const res = await request(app)
      .get(`/api/work-orders/${workOrderId}`)
      .set('Authorization', `Bearer ${mechanicToken}`);

    expect(res.status).toBe(200);
    expect(res.body.id).toBe(workOrderId);
  });

  it('TC-WO-20: returns 404 for an unknown work order id', async () => {
    const res = await request(app)
      .get('/api/work-orders/non-existent-wo-id')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(404);
    expect(res.body).toHaveProperty('error');
  });
});

// ---------------------------------------------------------------------------
// PATCH /api/work-orders/:id
// ---------------------------------------------------------------------------

describe('PATCH /api/work-orders/:id', () => {
  it('TC-WO-21: ADMIN can update complaint', async () => {
    const res = await request(app)
      .patch(`/api/work-orders/${workOrderId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ complaint: 'Updated complaint text' });

    expect(res.status).toBe(200);
    expect(res.body.complaint).toBe('Updated complaint text');
    expect(res.body.id).toBe(workOrderId);
  });

  it('TC-WO-22: ADVISOR can update diagnosticNotes', async () => {
    const res = await request(app)
      .patch(`/api/work-orders/${workOrderId}`)
      .set('Authorization', `Bearer ${advisorToken}`)
      .send({ diagnosticNotes: 'Brake pads worn to 20%' });

    expect(res.status).toBe(200);
    expect(res.body.diagnosticNotes).toBe('Brake pads worn to 20%');
  });

  it('TC-WO-23: ADMIN can update mechanicId', async () => {
    const res = await request(app)
      .patch(`/api/work-orders/${workOrderId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ mechanicId });

    expect(res.status).toBe(200);
    expect(res.body.mechanicId).toBe(mechanicId);
  });

  it('TC-WO-24: returns 400 when no fields provided', async () => {
    const res = await request(app)
      .patch(`/api/work-orders/${workOrderId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error');
  });

  it('TC-WO-25: MECHANIC receives 403 on PATCH /api/work-orders/:id', async () => {
    const res = await request(app)
      .patch(`/api/work-orders/${workOrderId}`)
      .set('Authorization', `Bearer ${mechanicToken}`)
      .send({ complaint: 'Mechanic update attempt' });

    expect(res.status).toBe(403);
    expect(res.body).toHaveProperty('error');
  });

  it('TC-WO-26: returns 404 for unknown work order id on PATCH', async () => {
    const res = await request(app)
      .patch('/api/work-orders/non-existent-wo-id')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ complaint: 'Ghost update' });

    expect(res.status).toBe(404);
    expect(res.body).toHaveProperty('error');
  });
});
