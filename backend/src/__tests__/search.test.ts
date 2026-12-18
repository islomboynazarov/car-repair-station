/**
 * Integration tests for INC-11 — Global Search API & Audit Log endpoint.
 *
 * TC-SRCH-01: GET /api/search?q=<name> returns customers matching fullName
 * TC-SRCH-02: GET /api/search?q=<phone> returns customers matching phone
 * TC-SRCH-03: GET /api/search?q=<vin> returns vehicles matching VIN
 * TC-SRCH-04: GET /api/search?q=<plate> returns vehicles matching licensePlate
 * TC-SRCH-05: GET /api/search?q= (empty) returns 400
 * TC-SRCH-05b: GET /api/search (missing q) returns 400
 * TC-SRCH-06: Soft-deleted customers are excluded from search results
 * TC-SRCH-07: Soft-deleted vehicles are excluded from search results
 * TC-SRCH-08: Response shape is { customers: [...], vehicles: [...] }
 * TC-SRCH-09: Returns 401 without authentication token
 * TC-SRCH-10: GET /api/work-orders/:id/audit-log returns entries ascending by createdAt
 * TC-SRCH-11: GET /api/work-orders/:id/audit-log returns 404 for non-existent work order
 * TC-SRCH-12: GET /api/work-orders/:id/audit-log returns 401 without token
 */

process.env.JWT_SECRET = 'test-jwt-secret-inc11-srch';

import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import request from 'supertest';
import { setupTestDb, teardownTestDb, testPrisma } from '../test-helpers/db';
import app from '../test-helpers/app';
import { hashPassword } from '../utils/password';
import { signToken } from '../utils/jwt';

// Token / ID holders
let adminToken: string;
let advisorId:  string;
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

  // Employees
  const adminHash = await hashPassword('AdminPass123!');
  const admin = await testPrisma.employee.create({
    data: { fullName: 'SRCH Test Admin', role: 'ADMIN', hourlyRate: 0, passwordHash: adminHash },
  });
  adminToken = signToken({ sub: admin.id, role: 'ADMIN' });

  const advisorHash = await hashPassword('AdvPass456!');
  const advisor = await testPrisma.employee.create({
    data: { fullName: 'SRCH Test Advisor', role: 'ADVISOR', hourlyRate: 25, passwordHash: advisorHash },
  });
  advisorId = advisor.id;

  // Customers — various names/phones for search testing
  await testPrisma.customer.create({
    data: { fullName: 'John Smith',   phone: '+1-555-100-0001' },
  });
  await testPrisma.customer.create({
    data: { fullName: 'Jane Doe',     phone: '+1-555-100-0002' },
  });
  await testPrisma.customer.create({
    data: { fullName: 'Bob Johnson',  phone: '+1-555-200-0003' },
  });
  // Soft-deleted customer that would otherwise match "Johnny"
  await testPrisma.customer.create({
    data: { fullName: 'Johnny Deleted', phone: '+1-555-100-9999', deletedAt: new Date() },
  });

  // A customer used as vehicle owner
  const owner = await testPrisma.customer.create({
    data: { fullName: 'Alice Brown', phone: '+1-555-300-0001' },
  });

  // Vehicles for VIN/plate search testing
  const vehicle = await testPrisma.vehicle.create({
    data: {
      customerId:   owner.id,
      make:         'Toyota',
      model:        'Corolla',
      year:         2019,
      vin:          'SRCHVIN123456',
      licensePlate: 'SRCH-ABC-001',
      mileage:      20000,
      color:        'Red',
    },
  });
  vehicleId = vehicle.id;

  await testPrisma.vehicle.create({
    data: {
      customerId:   owner.id,
      make:         'Honda',
      model:        'Accord',
      year:         2020,
      vin:          'SRCHVIN789012',
      licensePlate: 'SRCH-XYZ-002',
      mileage:      15000,
      color:        'Blue',
    },
  });

  // Soft-deleted vehicle that would otherwise match SRCHVIN-DEL
  await testPrisma.vehicle.create({
    data: {
      customerId:   owner.id,
      make:         'Ford',
      model:        'Focus',
      year:         2018,
      vin:          'SRCHVIN-DEL-001',
      licensePlate: 'DELETED-001',
      mileage:      50000,
      color:        'Green',
      deletedAt:    new Date(),
    },
  });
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
// TC-SRCH-01: Search by fullName
// ---------------------------------------------------------------------------

describe('GET /api/search — customer fullName match', () => {
  it('TC-SRCH-01: returns customers whose fullName contains the query', async () => {
    const res = await request(app)
      .get('/api/search?q=John')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('customers');
    expect(Array.isArray(res.body.customers)).toBe(true);

    const names: string[] = res.body.customers.map((c: { fullName: string }) => c.fullName);
    // 'John Smith' and 'Bob Johnson' both contain 'John'; case-insensitive
    expect(names).toContain('John Smith');
    expect(names).toContain('Bob Johnson');
  });
});

// ---------------------------------------------------------------------------
// TC-SRCH-02: Search by phone
// ---------------------------------------------------------------------------

describe('GET /api/search — customer phone match', () => {
  it('TC-SRCH-02: returns customers whose phone contains the query', async () => {
    const res = await request(app)
      .get('/api/search?q=555-100')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.customers)).toBe(true);

    const phones: string[] = res.body.customers.map((c: { phone: string }) => c.phone);
    expect(phones.some((p) => p.includes('555-100-0001'))).toBe(true); // John Smith
    expect(phones.some((p) => p.includes('555-100-0002'))).toBe(true); // Jane Doe
  });
});

// ---------------------------------------------------------------------------
// TC-SRCH-03: Search by VIN
// ---------------------------------------------------------------------------

describe('GET /api/search — vehicle VIN match', () => {
  it('TC-SRCH-03: returns vehicles whose VIN contains the query', async () => {
    const res = await request(app)
      .get('/api/search?q=SRCHVIN123')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.vehicles)).toBe(true);
    expect(res.body.vehicles).toHaveLength(1);
    expect(res.body.vehicles[0].vin).toBe('SRCHVIN123456');
  });
});

// ---------------------------------------------------------------------------
// TC-SRCH-04: Search by licensePlate
// ---------------------------------------------------------------------------

describe('GET /api/search — vehicle licensePlate match', () => {
  it('TC-SRCH-04: returns vehicles whose licensePlate contains the query', async () => {
    const res = await request(app)
      .get('/api/search?q=SRCH-ABC')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.vehicles)).toBe(true);
    expect(res.body.vehicles).toHaveLength(1);
    expect(res.body.vehicles[0].licensePlate).toBe('SRCH-ABC-001');
  });
});

// ---------------------------------------------------------------------------
// TC-SRCH-05: Empty / missing query returns 400
// ---------------------------------------------------------------------------

describe('GET /api/search — empty/missing query', () => {
  it('TC-SRCH-05: empty q returns 400', async () => {
    const res = await request(app)
      .get('/api/search?q=')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error');
  });

  it('TC-SRCH-05b: missing q parameter returns 400', async () => {
    const res = await request(app)
      .get('/api/search')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error');
  });
});

// ---------------------------------------------------------------------------
// TC-SRCH-06: Soft-deleted customers excluded
// ---------------------------------------------------------------------------

describe('GET /api/search — soft-deleted customers excluded', () => {
  it('TC-SRCH-06: soft-deleted customer does not appear in search results', async () => {
    const res = await request(app)
      .get('/api/search?q=Johnny')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    const names: string[] = res.body.customers.map((c: { fullName: string }) => c.fullName);
    expect(names).not.toContain('Johnny Deleted');
  });
});

// ---------------------------------------------------------------------------
// TC-SRCH-07: Soft-deleted vehicles excluded
// ---------------------------------------------------------------------------

describe('GET /api/search — soft-deleted vehicles excluded', () => {
  it('TC-SRCH-07: soft-deleted vehicle does not appear in search results', async () => {
    const res = await request(app)
      .get('/api/search?q=SRCHVIN-DEL')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    const vins: string[] = res.body.vehicles.map((v: { vin: string }) => v.vin);
    expect(vins).not.toContain('SRCHVIN-DEL-001');
  });
});

// ---------------------------------------------------------------------------
// TC-SRCH-08: Response shape
// ---------------------------------------------------------------------------

describe('GET /api/search — response shape', () => {
  it('TC-SRCH-08: response has { customers: [...], vehicles: [...] }', async () => {
    const res = await request(app)
      .get('/api/search?q=SRCH')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('customers');
    expect(res.body).toHaveProperty('vehicles');
    expect(Array.isArray(res.body.customers)).toBe(true);
    expect(Array.isArray(res.body.vehicles)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// TC-SRCH-09: 401 without token
// ---------------------------------------------------------------------------

describe('GET /api/search — authentication', () => {
  it('TC-SRCH-09: returns 401 without an authentication token', async () => {
    const res = await request(app)
      .get('/api/search?q=john');

    expect(res.status).toBe(401);
  });
});

// ---------------------------------------------------------------------------
// TC-SRCH-10, 11, 12: Audit Log endpoint
// ---------------------------------------------------------------------------

describe('GET /api/work-orders/:id/audit-log', () => {
  it('TC-SRCH-10: returns audit log entries in ascending createdAt order', async () => {
    // Create a work order directly in the DB
    const wo = await testPrisma.workOrder.create({
      data: {
        vehicleId,
        advisorId,
        intakeDate:  new Date(),
        complaint:   'Audit log ordering test',
        status:      'Appointment',
        totalAmount: 0,
        paidAmount:  0,
      },
    });

    // Insert three AuditLog rows with explicit out-of-sequence timestamps
    const t1 = new Date('2025-01-01T10:00:00.000Z');
    const t2 = new Date('2025-01-01T11:00:00.000Z');
    const t3 = new Date('2025-01-01T12:00:00.000Z');

    // Intentionally insert t2, t3, t1 to verify the endpoint sorts correctly
    await testPrisma.auditLog.create({
      data: {
        workOrderId: wo.id,
        actorId:     advisorId,
        action:      'STATUS_CHANGE',
        fromValue:   'Appointment',
        toValue:     'WorkOrder',
        createdAt:   t2,
      },
    });
    await testPrisma.auditLog.create({
      data: {
        workOrderId: wo.id,
        actorId:     advisorId,
        action:      'STATUS_CHANGE',
        fromValue:   'WorkOrder',
        toValue:     'InProgress',
        createdAt:   t3,
      },
    });
    await testPrisma.auditLog.create({
      data: {
        workOrderId: wo.id,
        actorId:     advisorId,
        action:      'AMOUNT_CHANGE',
        fromValue:   '0',
        toValue:     '100',
        createdAt:   t1,
      },
    });

    const res = await request(app)
      .get(`/api/work-orders/${wo.id}/audit-log`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body).toHaveLength(3);

    // Verify ascending order
    const times = res.body.map((e: { createdAt: string }) => new Date(e.createdAt).getTime());
    expect(times[0]).toBeLessThan(times[1]);
    expect(times[1]).toBeLessThan(times[2]);

    // t1 is earliest — AMOUNT_CHANGE
    expect(res.body[0].action).toBe('AMOUNT_CHANGE');
    // t2 — Appointment → WorkOrder
    expect(res.body[1].action).toBe('STATUS_CHANGE');
    expect(res.body[1].fromValue).toBe('Appointment');
    // t3 — WorkOrder → InProgress
    expect(res.body[2].action).toBe('STATUS_CHANGE');
    expect(res.body[2].fromValue).toBe('WorkOrder');
  });

  it('TC-SRCH-11: returns 404 for a non-existent work order ID', async () => {
    const res = await request(app)
      .get('/api/work-orders/non-existent-wo-audit-id/audit-log')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(404);
    expect(res.body).toHaveProperty('error');
  });

  it('TC-SRCH-12: returns 401 without an authentication token', async () => {
    const res = await request(app)
      .get(`/api/work-orders/${vehicleId}/audit-log`);

    expect(res.status).toBe(401);
  });
});
