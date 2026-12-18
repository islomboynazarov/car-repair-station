/**
 * Integration tests for INC-07 — Employee, Service & Part Catalog API.
 *
 * Tests:
 *   Services:
 *     - POST /api/services — creates a service, returns 201 (ADMIN/ADVISOR)
 *     - POST /api/services — returns 403 for MECHANIC role
 *     - POST /api/services — returns 400 for missing fields
 *     - POST /api/services — returns 409 for duplicate code
 *     - GET  /api/services — returns all services (all roles)
 *     - PATCH /api/services/:id — updates price / standardHours
 *     - PATCH /api/services/:id — returns 404 for non-existent service
 *     - DELETE /api/services/:id — hard-deletes the service
 *     - DELETE /api/services/:id — returns 404 for non-existent service
 *
 *   Parts:
 *     - POST /api/parts — creates a part with unique sku, returns 201 (ADMIN/ADVISOR)
 *     - POST /api/parts — returns 409 for duplicate sku
 *     - POST /api/parts — returns 403 for MECHANIC role
 *     - GET  /api/parts — returns all parts (all roles)
 *     - PATCH /api/parts/:id — updates fields
 *     - DELETE /api/parts/:id — hard-deletes the part
 *
 *   Employees:
 *     - POST /api/employees — creates an employee (ADMIN only), returns 201
 *     - POST /api/employees — returns 403 for ADVISOR role
 *     - POST /api/employees — returns 400 for missing fields
 *     - POST /api/employees — never returns passwordHash
 *     - GET  /api/employees — returns employees without passwordHash (ADMIN)
 *     - PATCH /api/employees/:id — updates non-sensitive fields
 *     - GET  /api/employees — returns 403 for ADVISOR
 */

// Set JWT_SECRET before any module code runs.
process.env.JWT_SECRET = 'test-jwt-secret-inc07';

import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import request from 'supertest';
import { setupTestDb, teardownTestDb, testPrisma } from '../test-helpers/db';
import app from '../test-helpers/app';
import { hashPassword } from '../utils/password';
import { signToken } from '../utils/jwt';

// Tokens for different roles
let adminToken: string;
let advisorToken: string;
let mechanicToken: string;

let adminEmployeeId: string;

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
  await testPrisma.part.deleteMany();
  await testPrisma.service.deleteMany();
  await testPrisma.employee.deleteMany();

  // Create employees for token generation
  const adminHash = await hashPassword('AdminPass123!');
  const admin = await testPrisma.employee.create({
    data: {
      fullName: 'Catalog Test Admin',
      role: 'ADMIN',
      hourlyRate: 0,
      passwordHash: adminHash,
    },
  });
  adminEmployeeId = admin.id;
  adminToken = signToken({ sub: admin.id, role: 'ADMIN' });

  const advisorHash = await hashPassword('AdvisorPass123!');
  const advisor = await testPrisma.employee.create({
    data: {
      fullName: 'Catalog Test Advisor',
      role: 'ADVISOR',
      hourlyRate: 25,
      passwordHash: advisorHash,
    },
  });
  advisorToken = signToken({ sub: advisor.id, role: 'ADVISOR' });

  const mechanicHash = await hashPassword('MechPass123!');
  const mechanic = await testPrisma.employee.create({
    data: {
      fullName: 'Catalog Test Mechanic',
      role: 'MECHANIC',
      hourlyRate: 20,
      passwordHash: mechanicHash,
    },
  });
  mechanicToken = signToken({ sub: mechanic.id, role: 'MECHANIC' });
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
// Services API
// ---------------------------------------------------------------------------

describe('POST /api/services', () => {
  it('TC-CAT-01: ADMIN can create a service and receives 201', async () => {
    const res = await request(app)
      .post('/api/services')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'OIL-CHANGE-001',
        name: 'Full Synthetic Oil Change',
        standardHours: 0.5,
        price: 79.99,
      });

    expect(res.status).toBe(201);
    expect(res.body).toHaveProperty('id');
    expect(res.body.code).toBe('OIL-CHANGE-001');
    expect(res.body.name).toBe('Full Synthetic Oil Change');
    expect(res.body.standardHours).toBe(0.5);
    expect(res.body.price).toBe(79.99);
  });

  it('TC-CAT-02: ADVISOR can create a service and receives 201', async () => {
    const res = await request(app)
      .post('/api/services')
      .set('Authorization', `Bearer ${advisorToken}`)
      .send({
        code: 'BRAKE-INSPECT-001',
        name: 'Brake Inspection',
        standardHours: 1.0,
        price: 49.99,
      });

    expect(res.status).toBe(201);
    expect(res.body).toHaveProperty('id');
    expect(res.body.code).toBe('BRAKE-INSPECT-001');
  });

  it('TC-CAT-03: MECHANIC receives 403 when attempting to create a service', async () => {
    const res = await request(app)
      .post('/api/services')
      .set('Authorization', `Bearer ${mechanicToken}`)
      .send({
        code: 'ENGINE-DIAG-001',
        name: 'Engine Diagnostics',
        standardHours: 1.5,
        price: 99.99,
      });

    expect(res.status).toBe(403);
    expect(res.body).toHaveProperty('error');
  });

  it('TC-CAT-04: returns 400 when code is missing', async () => {
    const res = await request(app)
      .post('/api/services')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Missing Code Service',
        standardHours: 1.0,
        price: 50,
      });

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error');
  });

  it('TC-CAT-05: returns 400 when name is missing', async () => {
    const res = await request(app)
      .post('/api/services')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'NO-NAME-001',
        standardHours: 1.0,
        price: 50,
      });

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error');
  });

  it('TC-CAT-06: returns 409 for duplicate code', async () => {
    const res = await request(app)
      .post('/api/services')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'OIL-CHANGE-001', // already exists from TC-CAT-01
        name: 'Duplicate Oil Change',
        standardHours: 0.5,
        price: 60.0,
      });

    expect(res.status).toBe(409);
    expect(res.body).toHaveProperty('error');
  });

  it('TC-CAT-07: returns 401 without authentication', async () => {
    const res = await request(app)
      .post('/api/services')
      .send({
        code: 'NO-AUTH-001',
        name: 'No Auth Service',
        standardHours: 1.0,
        price: 50,
      });

    expect(res.status).toBe(401);
  });
});

describe('GET /api/services', () => {
  it('TC-CAT-08: ADMIN can list services', async () => {
    const res = await request(app)
      .get('/api/services')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    // Should contain at least the ones created above
    expect(res.body.length).toBeGreaterThanOrEqual(2);
  });

  it('TC-CAT-09: MECHANIC can list services (all authenticated roles)', async () => {
    const res = await request(app)
      .get('/api/services')
      .set('Authorization', `Bearer ${mechanicToken}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });

  it('TC-CAT-10: ADVISOR can list services', async () => {
    const res = await request(app)
      .get('/api/services')
      .set('Authorization', `Bearer ${advisorToken}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });

  it('TC-CAT-11: returns 401 without authentication', async () => {
    const res = await request(app).get('/api/services');

    expect(res.status).toBe(401);
  });
});

describe('PATCH /api/services/:id', () => {
  let serviceId: string;

  beforeAll(async () => {
    // Create a dedicated service for update tests
    const service = await testPrisma.service.create({
      data: {
        code: 'UPDATE-TEST-SVC-001',
        name: 'Update Test Service',
        standardHours: 2.0,
        price: 100.0,
      },
    });
    serviceId = service.id;
  });

  it('TC-CAT-12: ADMIN can update price of a service', async () => {
    const res = await request(app)
      .patch(`/api/services/${serviceId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ price: 120.0 });

    expect(res.status).toBe(200);
    expect(res.body.price).toBe(120.0);
    expect(res.body.id).toBe(serviceId);
  });

  it('TC-CAT-13: ADVISOR can update standardHours of a service', async () => {
    const res = await request(app)
      .patch(`/api/services/${serviceId}`)
      .set('Authorization', `Bearer ${advisorToken}`)
      .send({ standardHours: 2.5 });

    expect(res.status).toBe(200);
    expect(res.body.standardHours).toBe(2.5);
  });

  it('TC-CAT-14: returns 404 for non-existent service', async () => {
    const res = await request(app)
      .patch('/api/services/non-existent-id')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ price: 150.0 });

    expect(res.status).toBe(404);
    expect(res.body).toHaveProperty('error');
  });

  it('TC-CAT-15: MECHANIC receives 403 when attempting to update a service', async () => {
    const res = await request(app)
      .patch(`/api/services/${serviceId}`)
      .set('Authorization', `Bearer ${mechanicToken}`)
      .send({ price: 50.0 });

    expect(res.status).toBe(403);
  });
});

describe('DELETE /api/services/:id', () => {
  it('TC-CAT-16: ADMIN can hard-delete a service', async () => {
    // Create a service to delete
    const service = await testPrisma.service.create({
      data: {
        code: 'DELETE-TEST-SVC-001',
        name: 'Service To Delete',
        standardHours: 1.0,
        price: 50.0,
      },
    });

    const res = await request(app)
      .delete(`/api/services/${service.id}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);

    // Verify it's gone from the database
    const deleted = await testPrisma.service.findUnique({ where: { id: service.id } });
    expect(deleted).toBeNull();
  });

  it('TC-CAT-17: returns 404 for non-existent service on delete', async () => {
    const res = await request(app)
      .delete('/api/services/non-existent-id')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(404);
    expect(res.body).toHaveProperty('error');
  });

  it('TC-CAT-18: MECHANIC receives 403 when attempting to delete a service', async () => {
    const service = await testPrisma.service.create({
      data: {
        code: 'DELETE-TEST-SVC-002',
        name: 'Service Mechanic Delete',
        standardHours: 1.0,
        price: 50.0,
      },
    });

    const res = await request(app)
      .delete(`/api/services/${service.id}`)
      .set('Authorization', `Bearer ${mechanicToken}`);

    expect(res.status).toBe(403);

    // Clean up
    await testPrisma.service.delete({ where: { id: service.id } });
  });
});

// ---------------------------------------------------------------------------
// Parts API
// ---------------------------------------------------------------------------

describe('POST /api/parts', () => {
  it('TC-CAT-19: ADMIN can create a part with unique sku and receives 201', async () => {
    const res = await request(app)
      .post('/api/parts')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        sku: 'OIL-FILTER-5W30',
        name: 'Oil Filter 5W-30',
        purchasePrice: 8.5,
        salePrice: 15.0,
      });

    expect(res.status).toBe(201);
    expect(res.body).toHaveProperty('id');
    expect(res.body.sku).toBe('OIL-FILTER-5W30');
    expect(res.body.name).toBe('Oil Filter 5W-30');
    expect(res.body.purchasePrice).toBe(8.5);
    expect(res.body.salePrice).toBe(15.0);
  });

  it('TC-CAT-20: ADVISOR can create a part and receives 201', async () => {
    const res = await request(app)
      .post('/api/parts')
      .set('Authorization', `Bearer ${advisorToken}`)
      .send({
        sku: 'BRAKE-PAD-FRONT-001',
        name: 'Front Brake Pads',
        purchasePrice: 25.0,
        salePrice: 55.0,
      });

    expect(res.status).toBe(201);
    expect(res.body).toHaveProperty('id');
  });

  it('TC-CAT-21: returns 409 for duplicate sku', async () => {
    const res = await request(app)
      .post('/api/parts')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        sku: 'OIL-FILTER-5W30', // already exists from TC-CAT-19
        name: 'Duplicate Oil Filter',
        purchasePrice: 7.0,
        salePrice: 12.0,
      });

    expect(res.status).toBe(409);
    expect(res.body).toHaveProperty('error');
  });

  it('TC-CAT-22: MECHANIC receives 403 when attempting to create a part', async () => {
    const res = await request(app)
      .post('/api/parts')
      .set('Authorization', `Bearer ${mechanicToken}`)
      .send({
        sku: 'MECHANIC-PART-001',
        name: 'Mechanic Part',
        purchasePrice: 5.0,
        salePrice: 10.0,
      });

    expect(res.status).toBe(403);
    expect(res.body).toHaveProperty('error');
  });

  it('TC-CAT-23: returns 400 when sku is missing', async () => {
    const res = await request(app)
      .post('/api/parts')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Missing SKU Part',
        purchasePrice: 5.0,
        salePrice: 10.0,
      });

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error');
  });

  it('TC-CAT-24: returns 400 when name is missing', async () => {
    const res = await request(app)
      .post('/api/parts')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        sku: 'NO-NAME-PART-001',
        purchasePrice: 5.0,
        salePrice: 10.0,
      });

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error');
  });
});

describe('GET /api/parts', () => {
  it('TC-CAT-25: ADMIN can list parts', async () => {
    const res = await request(app)
      .get('/api/parts')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body.length).toBeGreaterThanOrEqual(2);
  });

  it('TC-CAT-26: MECHANIC can list parts (all authenticated roles)', async () => {
    const res = await request(app)
      .get('/api/parts')
      .set('Authorization', `Bearer ${mechanicToken}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });

  it('TC-CAT-27: returns 401 without authentication', async () => {
    const res = await request(app).get('/api/parts');

    expect(res.status).toBe(401);
  });
});

describe('PATCH /api/parts/:id', () => {
  let partId: string;

  beforeAll(async () => {
    const part = await testPrisma.part.create({
      data: {
        sku: 'UPDATE-TEST-PART-001',
        name: 'Update Test Part',
        purchasePrice: 10.0,
        salePrice: 20.0,
      },
    });
    partId = part.id;
  });

  it('TC-CAT-28: ADMIN can update salePrice of a part', async () => {
    const res = await request(app)
      .patch(`/api/parts/${partId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ salePrice: 25.0 });

    expect(res.status).toBe(200);
    expect(res.body.salePrice).toBe(25.0);
    expect(res.body.id).toBe(partId);
  });

  it('TC-CAT-29: returns 404 for non-existent part', async () => {
    const res = await request(app)
      .patch('/api/parts/non-existent-part-id')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ salePrice: 30.0 });

    expect(res.status).toBe(404);
    expect(res.body).toHaveProperty('error');
  });

  it('TC-CAT-30: MECHANIC receives 403 when attempting to update a part', async () => {
    const res = await request(app)
      .patch(`/api/parts/${partId}`)
      .set('Authorization', `Bearer ${mechanicToken}`)
      .send({ salePrice: 15.0 });

    expect(res.status).toBe(403);
  });
});

describe('DELETE /api/parts/:id', () => {
  it('TC-CAT-31: ADMIN can hard-delete a part', async () => {
    const part = await testPrisma.part.create({
      data: {
        sku: 'DELETE-TEST-PART-001',
        name: 'Part To Delete',
        purchasePrice: 5.0,
        salePrice: 12.0,
      },
    });

    const res = await request(app)
      .delete(`/api/parts/${part.id}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);

    // Verify it's gone
    const deleted = await testPrisma.part.findUnique({ where: { id: part.id } });
    expect(deleted).toBeNull();
  });

  it('TC-CAT-32: returns 404 for non-existent part on delete', async () => {
    const res = await request(app)
      .delete('/api/parts/non-existent-part-id')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(404);
    expect(res.body).toHaveProperty('error');
  });
});

// ---------------------------------------------------------------------------
// Employees API
// ---------------------------------------------------------------------------

describe('POST /api/employees', () => {
  it('TC-CAT-33: ADMIN can create an employee and receives 201', async () => {
    const res = await request(app)
      .post('/api/employees')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        fullName: 'New Test Mechanic',
        role: 'MECHANIC',
        hourlyRate: 22.5,
        password: 'SecurePass123!',
        specialization: 'Engine Repair',
      });

    expect(res.status).toBe(201);
    expect(res.body).toHaveProperty('id');
    expect(res.body.fullName).toBe('New Test Mechanic');
    expect(res.body.role).toBe('MECHANIC');
    expect(res.body.hourlyRate).toBe(22.5);
    expect(res.body.specialization).toBe('Engine Repair');
    // passwordHash must NOT be in response
    expect(res.body).not.toHaveProperty('passwordHash');
  });

  it('TC-CAT-34: ADVISOR receives 403 when attempting to create an employee', async () => {
    const res = await request(app)
      .post('/api/employees')
      .set('Authorization', `Bearer ${advisorToken}`)
      .send({
        fullName: 'Advisor Created Employee',
        role: 'MECHANIC',
        hourlyRate: 20,
        password: 'SomePass123!',
      });

    expect(res.status).toBe(403);
    expect(res.body).toHaveProperty('error');
  });

  it('TC-CAT-35: MECHANIC receives 403 when attempting to create an employee', async () => {
    const res = await request(app)
      .post('/api/employees')
      .set('Authorization', `Bearer ${mechanicToken}`)
      .send({
        fullName: 'Mechanic Created Employee',
        role: 'MECHANIC',
        hourlyRate: 20,
        password: 'SomePass123!',
      });

    expect(res.status).toBe(403);
  });

  it('TC-CAT-36: returns 400 when fullName is missing', async () => {
    const res = await request(app)
      .post('/api/employees')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        role: 'MECHANIC',
        hourlyRate: 20,
        password: 'SomePass123!',
      });

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error');
  });

  it('TC-CAT-37: returns 400 when role is invalid', async () => {
    const res = await request(app)
      .post('/api/employees')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        fullName: 'Invalid Role Employee',
        role: 'SUPERADMIN',
        hourlyRate: 20,
        password: 'SomePass123!',
      });

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error');
  });

  it('TC-CAT-38: returns 400 when password is missing', async () => {
    const res = await request(app)
      .post('/api/employees')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        fullName: 'No Password Employee',
        role: 'MECHANIC',
        hourlyRate: 20,
      });

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error');
  });

  it('TC-CAT-39: response never includes passwordHash', async () => {
    const res = await request(app)
      .post('/api/employees')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        fullName: 'No Hash In Response',
        role: 'ADVISOR',
        hourlyRate: 30,
        password: 'StrongPass123!',
      });

    expect(res.status).toBe(201);
    expect(res.body).not.toHaveProperty('passwordHash');
  });
});

describe('GET /api/employees', () => {
  it('TC-CAT-40: ADMIN can list employees and passwordHash is omitted', async () => {
    const res = await request(app)
      .get('/api/employees')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    // All employees must have no passwordHash
    for (const emp of res.body) {
      expect(emp).not.toHaveProperty('passwordHash');
      expect(emp).toHaveProperty('id');
      expect(emp).toHaveProperty('fullName');
      expect(emp).toHaveProperty('role');
    }
  });

  it('TC-CAT-41: ADVISOR receives 403 when listing employees', async () => {
    const res = await request(app)
      .get('/api/employees')
      .set('Authorization', `Bearer ${advisorToken}`);

    expect(res.status).toBe(403);
  });

  it('TC-CAT-42: MECHANIC receives 403 when listing employees', async () => {
    const res = await request(app)
      .get('/api/employees')
      .set('Authorization', `Bearer ${mechanicToken}`);

    expect(res.status).toBe(403);
  });

  it('TC-CAT-43: returns 401 without authentication', async () => {
    const res = await request(app).get('/api/employees');

    expect(res.status).toBe(401);
  });
});

describe('PATCH /api/employees/:id', () => {
  it('TC-CAT-44: ADMIN can update employee fullName and hourlyRate', async () => {
    const res = await request(app)
      .patch(`/api/employees/${adminEmployeeId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ fullName: 'Updated Admin Name', hourlyRate: 50 });

    expect(res.status).toBe(200);
    expect(res.body.fullName).toBe('Updated Admin Name');
    expect(res.body.hourlyRate).toBe(50);
    expect(res.body).not.toHaveProperty('passwordHash');
  });

  it('TC-CAT-45: returns 404 for non-existent employee', async () => {
    const res = await request(app)
      .patch('/api/employees/non-existent-emp-id')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ fullName: 'Ghost Employee' });

    expect(res.status).toBe(404);
    expect(res.body).toHaveProperty('error');
  });

  it('TC-CAT-46: ADVISOR receives 403 when attempting to update an employee', async () => {
    const res = await request(app)
      .patch(`/api/employees/${adminEmployeeId}`)
      .set('Authorization', `Bearer ${advisorToken}`)
      .send({ fullName: 'Advisor Attempted Update' });

    expect(res.status).toBe(403);
  });
});
