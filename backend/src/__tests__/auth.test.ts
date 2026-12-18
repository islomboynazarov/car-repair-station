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

// Set JWT_SECRET before any module code runs (required by jwt.ts).
process.env.JWT_SECRET = 'test-jwt-secret-inc05';

import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import request from 'supertest';
import express from 'express';
import { setupTestDb, teardownTestDb, testPrisma } from '../test-helpers/db';
import app from '../test-helpers/app';
import { hashPassword } from '../utils/password';
import { signToken } from '../utils/jwt';
import { authenticate } from '../middleware/authenticate';
import { requireAssignedMechanic } from '../middleware/requireAssignedMechanic';

// IDs of seeded test employees
let adminEmployeeId: string;
let mechanicEmployeeId: string;
let otherMechanicId: string;

// IDs of test work orders
let assignedWorkOrderId: string;    // assigned to mechanicEmployeeId
let unassignedWorkOrderId: string;  // assigned to otherMechanicId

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

beforeAll(async () => {
  await setupTestDb();

  // Clean up any leftover data from previous test runs
  await testPrisma.auditLog.deleteMany();
  await testPrisma.lineItem.deleteMany();
  await testPrisma.payment.deleteMany();
  await testPrisma.workOrder.deleteMany();
  await testPrisma.vehicle.deleteMany();
  await testPrisma.customer.deleteMany();
  await testPrisma.employee.deleteMany();

  // Seed employees with known passwords
  const adminHash = await hashPassword(ADMIN_PASSWORD);
  const admin = await testPrisma.employee.create({
    data: {
      fullName: ADMIN_FULL_NAME,
      role: 'ADMIN',
      hourlyRate: 0,
      passwordHash: adminHash,
    },
  });
  adminEmployeeId = admin.id;

  const mechanicHash = await hashPassword(MECHANIC_PASSWORD);
  const mechanic = await testPrisma.employee.create({
    data: {
      fullName: MECHANIC_FULL_NAME,
      role: 'MECHANIC',
      hourlyRate: 20,
      passwordHash: mechanicHash,
    },
  });
  mechanicEmployeeId = mechanic.id;

  const otherMechanicHash = await hashPassword(OTHER_MECHANIC_PASSWORD);
  const otherMechanic = await testPrisma.employee.create({
    data: {
      fullName: OTHER_MECHANIC_FULL_NAME,
      role: 'MECHANIC',
      hourlyRate: 22,
      passwordHash: otherMechanicHash,
    },
  });
  otherMechanicId = otherMechanic.id;

  // Seed a customer and vehicle required for work orders (FK constraints)
  const customer = await testPrisma.customer.create({
    data: {
      fullName: 'Auth Test Customer',
      phone: '+1-555-AUTH-0001',
    },
  });

  const vehicle = await testPrisma.vehicle.create({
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
  const assignedWorkOrder = await testPrisma.workOrder.create({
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
  const unassignedWorkOrder = await testPrisma.workOrder.create({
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

afterAll(async () => {
  await testPrisma.auditLog.deleteMany();
  await testPrisma.lineItem.deleteMany();
  await testPrisma.payment.deleteMany();
  await testPrisma.workOrder.deleteMany();
  await testPrisma.vehicle.deleteMany();
  await testPrisma.customer.deleteMany();
  await testPrisma.employee.deleteMany();
  await teardownTestDb();
});

// ---------------------------------------------------------------------------
// Login endpoint
// ---------------------------------------------------------------------------

describe('POST /api/auth/login', () => {
  it('TC-AUTH-01: returns 200 and a JWT token for valid ADMIN credentials', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ fullName: ADMIN_FULL_NAME, password: ADMIN_PASSWORD });

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('token');
    expect(typeof res.body.token).toBe('string');
    expect(res.body.token.length).toBeGreaterThan(10);
  });

  it('TC-AUTH-02: returns 200 and a JWT token for valid MECHANIC credentials', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ fullName: MECHANIC_FULL_NAME, password: MECHANIC_PASSWORD });

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('token');
    expect(typeof res.body.token).toBe('string');
  });

  it('TC-AUTH-03: returns 401 for wrong password', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ fullName: ADMIN_FULL_NAME, password: 'WrongPassword!' });

    expect(res.status).toBe(401);
    expect(res.body).toHaveProperty('error', 'Invalid credentials');
  });

  it('TC-AUTH-04: returns 401 for unknown fullName', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ fullName: 'Nobody Here', password: 'SomePass123' });

    expect(res.status).toBe(401);
    expect(res.body).toHaveProperty('error', 'Invalid credentials');
  });

  it('TC-AUTH-05: returns 400 when fullName is missing', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ password: 'SomePass123' });

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error');
  });

  it('TC-AUTH-06: returns 400 when password is missing', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ fullName: ADMIN_FULL_NAME });

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error');
  });
});

// ---------------------------------------------------------------------------
// authenticate middleware — via /api/ping (protected ADMIN-only route)
// ---------------------------------------------------------------------------

describe('authenticate middleware via GET /api/ping', () => {
  it('TC-AUTH-07: returns 401 when no Authorization header is provided', async () => {
    const res = await request(app).get('/api/ping');

    expect(res.status).toBe(401);
    expect(res.body).toHaveProperty('error');
  });

  it('TC-AUTH-08: returns 401 when token is malformed', async () => {
    const res = await request(app)
      .get('/api/ping')
      .set('Authorization', 'Bearer not-a-valid-jwt');

    expect(res.status).toBe(401);
    expect(res.body).toHaveProperty('error');
  });

  it('TC-AUTH-09: returns 200 for a valid ADMIN token', async () => {
    const token = signToken({ sub: adminEmployeeId, role: 'ADMIN' });
    const res = await request(app)
      .get('/api/ping')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('pong', true);
  });
});

// ---------------------------------------------------------------------------
// requireRole middleware — via /api/ping (ADMIN-only)
// ---------------------------------------------------------------------------

describe('requireRole middleware via GET /api/ping', () => {
  it('TC-AUTH-10: returns 403 when a MECHANIC token is used on an ADMIN-only route', async () => {
    const token = signToken({ sub: mechanicEmployeeId, role: 'MECHANIC' });
    const res = await request(app)
      .get('/api/ping')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(403);
    expect(res.body).toHaveProperty('error');
  });

  it('TC-AUTH-11: returns 403 when an ADVISOR token is used on an ADMIN-only route', async () => {
    const token = signToken({ sub: 'some-advisor-id', role: 'ADVISOR' });
    const res = await request(app)
      .get('/api/ping')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(403);
    expect(res.body).toHaveProperty('error');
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
  const testApp = express();
  testApp.use(express.json());
  testApp.patch(
    '/work-orders/:id',
    authenticate,
    requireAssignedMechanic(testPrisma),
    (_req, res) => {
      res.json({ success: true });
    }
  );
  return testApp;
}

describe('requireAssignedMechanic middleware', () => {
  let mechanicTestApp: express.Application;

  beforeAll(() => {
    mechanicTestApp = createMechanicTestApp();
  });

  it('TC-AUTH-12: allows a mechanic to modify their own assigned work order', async () => {
    const token = signToken({ sub: mechanicEmployeeId, role: 'MECHANIC' });
    const res = await request(mechanicTestApp)
      .patch(`/work-orders/${assignedWorkOrderId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({});

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('success', true);
  });

  it('TC-AUTH-13: returns 403 when a mechanic tries to modify a work order assigned to a different mechanic', async () => {
    const token = signToken({ sub: mechanicEmployeeId, role: 'MECHANIC' });
    const res = await request(mechanicTestApp)
      .patch(`/work-orders/${unassignedWorkOrderId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({});

    expect(res.status).toBe(403);
    expect(res.body).toHaveProperty('error');
  });

  it('TC-AUTH-14: allows an ADMIN to modify any work order (bypasses mechanic check)', async () => {
    const token = signToken({ sub: adminEmployeeId, role: 'ADMIN' });
    const res = await request(mechanicTestApp)
      .patch(`/work-orders/${unassignedWorkOrderId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({});

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('success', true);
  });

  it('TC-AUTH-15: returns 404 when mechanic targets a non-existent work order', async () => {
    const token = signToken({ sub: mechanicEmployeeId, role: 'MECHANIC' });
    const res = await request(mechanicTestApp)
      .patch('/work-orders/non-existent-id')
      .set('Authorization', `Bearer ${token}`)
      .send({});

    expect(res.status).toBe(404);
    expect(res.body).toHaveProperty('error');
  });
});
