import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';
import { PrismaLibSql } from '@prisma/adapter-libsql';
import app from '../src/index';

function createTestPrisma() {
  const url = process.env.DATABASE_URL ?? 'file:./prisma/test.db';
  const adapter = new PrismaLibSql({ url });
  return new PrismaClient({ adapter });
}

const testPrisma = createTestPrisma();

const testEmployees = [
  {
    fullName: 'CatalogTest Admin',
    email: 'catalogtest-admin@testexample.com',
    password: 'adminpass123',
    role: 'ADMIN' as const,
    hourlyRate: 50,
  },
  {
    fullName: 'CatalogTest Advisor',
    email: 'catalogtest-advisor@testexample.com',
    password: 'advisorpass123',
    role: 'ADVISOR' as const,
    hourlyRate: 40,
  },
  {
    fullName: 'CatalogTest Mechanic',
    email: 'catalogtest-mechanic@testexample.com',
    password: 'mechanicpass123',
    role: 'MECHANIC' as const,
    hourlyRate: 30,
  },
];

let adminToken: string;
let advisorToken: string;
let mechanicToken: string;
let adminEmployee: { id: string };

// Track created resource IDs for cleanup
const createdServiceIds: string[] = [];
const createdPartIds: string[] = [];
// Track guard-test fixture IDs for soft-delete cleanup
const guardVehicleIds: string[] = [];
const guardCustomerIds: string[] = [];

beforeAll(async () => {
  for (const emp of testEmployees) {
    const passwordHash = await bcrypt.hash(emp.password, 10);
    await testPrisma.employee.upsert({
      where: { email: emp.email },
      update: { passwordHash },
      create: {
        fullName: emp.fullName,
        email: emp.email,
        role: emp.role,
        hourlyRate: emp.hourlyRate,
        passwordHash,
      },
    });
  }

  // Pre-clean: remove any test services/parts left over from interrupted runs
  // Service and Part have no deletedAt — hard-delete is explicitly allowed
  await testPrisma.service.deleteMany({
    where: { code: { startsWith: 'TEST-SVC-' } }
  });
  await testPrisma.part.deleteMany({
    where: { sku: { startsWith: 'TEST-PART-' } }
  });

  const adminLogin = await request(app)
    .post('/api/auth/login')
    .send({ email: 'catalogtest-admin@testexample.com', password: 'adminpass123' });
  adminToken = adminLogin.body.token;

  const advisorLogin = await request(app)
    .post('/api/auth/login')
    .send({ email: 'catalogtest-advisor@testexample.com', password: 'advisorpass123' });
  advisorToken = advisorLogin.body.token;

  const mechanicLogin = await request(app)
    .post('/api/auth/login')
    .send({ email: 'catalogtest-mechanic@testexample.com', password: 'mechanicpass123' });
  mechanicToken = mechanicLogin.body.token;

  const adminEmpRecord = await testPrisma.employee.findUnique({
    where: { email: 'catalogtest-admin@testexample.com' },
  });
  adminEmployee = adminEmpRecord!;
});

afterAll(async () => {
  // Hard-delete test services and parts (Service/Part have no deletedAt, hard-delete is permitted)
  const validServiceIds = createdServiceIds.filter((id): id is string => typeof id === 'string');
  if (validServiceIds.length > 0) {
    await testPrisma.service.deleteMany({ where: { id: { in: validServiceIds } } });
  }
  // Also clean up any test services by code prefix in case some weren't tracked
  await testPrisma.service.deleteMany({ where: { code: { startsWith: 'TEST-SVC-' } } });

  const validPartIds = createdPartIds.filter((id): id is string => typeof id === 'string');
  if (validPartIds.length > 0) {
    await testPrisma.part.deleteMany({ where: { id: { in: validPartIds } } });
  }
  // Also clean up any test parts by SKU prefix in case some weren't tracked
  await testPrisma.part.deleteMany({ where: { sku: { startsWith: 'TEST-PART-' } } });

  // Soft-delete vehicles and customers created for the 409 guard tests
  const validGuardVehicleIds = guardVehicleIds.filter((id): id is string => typeof id === 'string');
  if (validGuardVehicleIds.length > 0) {
    await testPrisma.vehicle.updateMany({
      where: { id: { in: validGuardVehicleIds } },
      data: { deletedAt: new Date() },
    });
  }
  const validGuardCustomerIds = guardCustomerIds.filter((id): id is string => typeof id === 'string');
  if (validGuardCustomerIds.length > 0) {
    await testPrisma.customer.updateMany({
      where: { id: { in: validGuardCustomerIds } },
      data: { deletedAt: new Date() },
    });
  }

  // Defensive cleanup: remove any remaining work orders (and their dependencies) that
  // reference catalog employees as advisorId or mechanicId, plus any line items with
  // performerId pointing to those employees. This guards against FK constraint violations
  // when deleting employees — triggered if a beforeEach/afterEach failed mid-cleanup in
  // the current run, or if the DB was not reset between runs.
  const catalogEmpRecords = await testPrisma.employee.findMany({
    where: { email: { in: testEmployees.map((e) => e.email) } },
    select: { id: true },
  });
  const catalogEmpIds = catalogEmpRecords.map((e) => e.id);
  if (catalogEmpIds.length > 0) {
    const woRefs = await testPrisma.workOrder.findMany({
      where: {
        OR: [
          { advisorId: { in: catalogEmpIds } },
          { mechanicId: { in: catalogEmpIds } },
        ],
      },
      select: { id: true },
    });
    const woRefIds = woRefs.map((w) => w.id);
    if (woRefIds.length > 0) {
      await testPrisma.lineItem.deleteMany({ where: { workOrderId: { in: woRefIds } } });
      await testPrisma.auditLog.deleteMany({ where: { workOrderId: { in: woRefIds } } });
      await testPrisma.workOrder.deleteMany({ where: { id: { in: woRefIds } } });
    }
    // Also clean up any line items with performerId referencing catalog employees
    await testPrisma.lineItem.deleteMany({
      where: { performerId: { in: catalogEmpIds } },
    });
  }

  for (const emp of testEmployees) {
    await testPrisma.employee.deleteMany({ where: { email: emp.email } });
  }
  await testPrisma.$disconnect();
});

// ─── Service Tests ─────────────────────────────────────────────────────────────

describe('GET /api/services — list all services', () => {
  it('returns 200 and an array for authenticated user', async () => {
    const res = await request(app)
      .get('/api/services')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });

  it('returns 200 for MECHANIC (GET accessible to all roles)', async () => {
    const res = await request(app)
      .get('/api/services')
      .set('Authorization', `Bearer ${mechanicToken}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });

  it('returns 401 without token', async () => {
    const res = await request(app).get('/api/services');
    expect(res.status).toBe(401);
  });
});

describe('POST /api/services', () => {
  it('creates a service and returns 201', async () => {
    const res = await request(app)
      .post('/api/services')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'TEST-SVC-01',
        name: 'Oil Change',
        standardHours: 0.5,
        price: 29.99,
      });

    expect(res.status).toBe(201);
    expect(res.body).toHaveProperty('id');
    expect(res.body.code).toBe('TEST-SVC-01');
    expect(res.body.name).toBe('Oil Change');
    expect(res.body.standardHours).toBe(0.5);
    expect(res.body.price).toBe(29.99);

    createdServiceIds.push(res.body.id);
  });

  it('ADVISOR can create a service', async () => {
    const res = await request(app)
      .post('/api/services')
      .set('Authorization', `Bearer ${advisorToken}`)
      .send({
        code: 'TEST-SVC-02',
        name: 'Tire Rotation',
        standardHours: 1.0,
        price: 49.99,
      });

    expect(res.status).toBe(201);
    expect(res.body.code).toBe('TEST-SVC-02');

    createdServiceIds.push(res.body.id);
  });

  it('returns 409 on duplicate code', async () => {
    const res = await request(app)
      .post('/api/services')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'TEST-SVC-01',
        name: 'Duplicate Service',
        standardHours: 1.0,
        price: 99.99,
      });

    expect(res.status).toBe(409);
    expect(res.body).toHaveProperty('error');
  });

  it('returns 403 when MECHANIC tries to create a service', async () => {
    const res = await request(app)
      .post('/api/services')
      .set('Authorization', `Bearer ${mechanicToken}`)
      .send({
        code: 'TEST-SVC-MECH',
        name: 'Mechanic Service',
        standardHours: 1.0,
        price: 99.99,
      });

    expect(res.status).toBe(403);
    expect(res.body).toHaveProperty('error', 'Forbidden');
  });

  it('returns 400 when code is missing', async () => {
    const res = await request(app)
      .post('/api/services')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'No Code Service', standardHours: 1.0, price: 50.0 });

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error', 'Validation error');
    expect(res.body).toHaveProperty('details');
  });

  it('returns 400 when name is missing', async () => {
    const res = await request(app)
      .post('/api/services')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 'TEST-SVC-NONAME', standardHours: 1.0, price: 50.0 });

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error', 'Validation error');
  });

  it('returns 400 when price is negative', async () => {
    const res = await request(app)
      .post('/api/services')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 'TEST-SVC-NEGPRICE', name: 'Bad Price', standardHours: 1.0, price: -10 });

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error', 'Validation error');
  });

  it('returns 401 without token', async () => {
    const res = await request(app)
      .post('/api/services')
      .send({ code: 'TEST-SVC-NOAUTH', name: 'No Auth', standardHours: 1.0, price: 10.0 });

    expect(res.status).toBe(401);
  });
});

describe('GET /api/services/:id', () => {
  let serviceId: string;

  beforeAll(async () => {
    const res = await request(app)
      .post('/api/services')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'TEST-SVC-03',
        name: 'Brake Inspection',
        standardHours: 1.5,
        price: 79.99,
      });
    serviceId = res.body.id;
    createdServiceIds.push(serviceId);
  });

  it('returns service by id', async () => {
    const res = await request(app)
      .get(`/api/services/${serviceId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.id).toBe(serviceId);
    expect(res.body.code).toBe('TEST-SVC-03');
    expect(res.body.name).toBe('Brake Inspection');
  });

  it('MECHANIC can GET service by id', async () => {
    const res = await request(app)
      .get(`/api/services/${serviceId}`)
      .set('Authorization', `Bearer ${mechanicToken}`);

    expect(res.status).toBe(200);
    expect(res.body.id).toBe(serviceId);
  });

  it('returns 404 for non-existent id', async () => {
    const res = await request(app)
      .get('/api/services/nonexistentid')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(404);
    expect(res.body).toHaveProperty('error', 'Service not found');
  });
});

describe('PATCH /api/services/:id', () => {
  let serviceId: string;

  beforeAll(async () => {
    const res = await request(app)
      .post('/api/services')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'TEST-SVC-04',
        name: 'Air Filter Replacement',
        standardHours: 0.75,
        price: 39.99,
      });
    serviceId = res.body.id;
    createdServiceIds.push(serviceId);
  });

  it('updates service name', async () => {
    const res = await request(app)
      .patch(`/api/services/${serviceId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Air Filter Replacement (Updated)' });

    expect(res.status).toBe(200);
    expect(res.body.name).toBe('Air Filter Replacement (Updated)');
    expect(res.body.code).toBe('TEST-SVC-04');
  });

  it('updates service price', async () => {
    const res = await request(app)
      .patch(`/api/services/${serviceId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ price: 44.99 });

    expect(res.status).toBe(200);
    expect(res.body.price).toBe(44.99);
  });

  it('ADVISOR can update a service', async () => {
    const res = await request(app)
      .patch(`/api/services/${serviceId}`)
      .set('Authorization', `Bearer ${advisorToken}`)
      .send({ standardHours: 1.0 });

    expect(res.status).toBe(200);
    expect(res.body.standardHours).toBe(1.0);
  });

  it('returns 409 when updating code to existing code', async () => {
    const res = await request(app)
      .patch(`/api/services/${serviceId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 'TEST-SVC-01' });

    expect(res.status).toBe(409);
    expect(res.body).toHaveProperty('error');
  });

  it('returns 404 for non-existent id', async () => {
    const res = await request(app)
      .patch('/api/services/nonexistentid')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Nobody' });

    expect(res.status).toBe(404);
  });

  it('returns 403 when MECHANIC tries to update', async () => {
    const res = await request(app)
      .patch(`/api/services/${serviceId}`)
      .set('Authorization', `Bearer ${mechanicToken}`)
      .send({ name: 'Mechanic Update' });

    expect(res.status).toBe(403);
  });

  it('returns 400 on invalid update data (negative price)', async () => {
    const res = await request(app)
      .patch(`/api/services/${serviceId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ price: -5 });

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error', 'Validation error');
  });
});

describe('DELETE /api/services/:id', () => {
  let serviceId: string;

  beforeAll(async () => {
    const res = await request(app)
      .post('/api/services')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'TEST-SVC-05',
        name: 'Coolant Flush',
        standardHours: 1.0,
        price: 59.99,
      });
    serviceId = res.body.id;
    createdServiceIds.push(serviceId);
  });

  describe('when service has line items', () => {
    let customer: { id: string };
    let vehicle: { id: string };
    let workOrder: { id: string };
    let lineItem: { id: string };

    beforeEach(async () => {
      const runId = Date.now().toString();
      customer = await testPrisma.customer.create({
        data: { fullName: 'Test Customer Del', phone: `555-DSVC-${runId}`, email: `del-svc-${runId}@test.com` },
      });
      guardCustomerIds.push(customer.id);
      vehicle = await testPrisma.vehicle.create({
        data: {
          customerId: customer.id,
          make: 'Toyota',
          model: 'Camry',
          year: 2020,
          vin: `DEL-SVC-${runId}`,
          licensePlate: `DSVC-${runId}`,
          mileage: 10000,
          color: 'White',
        },
      });
      guardVehicleIds.push(vehicle.id);
      workOrder = await testPrisma.workOrder.create({
        data: {
          vehicleId: vehicle.id,
          advisorId: adminEmployee.id,
          complaint: 'Test',
          status: 'APPOINTMENT',
        },
      });
      lineItem = await testPrisma.lineItem.create({
        data: {
          workOrderId: workOrder.id,
          type: 'SERVICE',
          serviceId: serviceId,
          quantity: 1,
          unitPrice: 99.99,
          subtotal: 99.99,
        },
      });
    });

    afterEach(async () => {
      await testPrisma.lineItem.deleteMany({ where: { id: lineItem.id } });
      await testPrisma.workOrder.deleteMany({ where: { id: workOrder.id } });
      await testPrisma.vehicle.updateMany({ where: { id: vehicle.id }, data: { deletedAt: new Date() } });
      await testPrisma.customer.updateMany({ where: { id: customer.id }, data: { deletedAt: new Date() } });
    });

    it('returns 409 when service has line items', async () => {
      const res = await request(app)
        .delete(`/api/services/${serviceId}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(409);
      expect(res.body.error).toMatch(/referenced/i);
    });

    it('service still exists after rejected delete', async () => {
      await request(app)
        .delete(`/api/services/${serviceId}`)
        .set('Authorization', `Bearer ${adminToken}`);
      const res = await request(app)
        .get(`/api/services/${serviceId}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
    });
  });

  it('returns 403 when MECHANIC tries to delete', async () => {
    const res = await request(app)
      .delete(`/api/services/${serviceId}`)
      .set('Authorization', `Bearer ${mechanicToken}`);

    expect(res.status).toBe(403);
  });

  it('deletes the service and returns { message: "Deleted" }', async () => {
    const res = await request(app)
      .delete(`/api/services/${serviceId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('message', 'Deleted');
  });

  it('returns 404 when trying to GET deleted service', async () => {
    const res = await request(app)
      .get(`/api/services/${serviceId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(404);
  });

  it('returns 404 when trying to delete again', async () => {
    const res = await request(app)
      .delete(`/api/services/${serviceId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(404);
  });
});

describe('GET /api/services — filter by code and name', () => {
  beforeAll(async () => {
    const res1 = await request(app)
      .post('/api/services')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 'TEST-SVC-FILTER-01', name: 'Transmission Flush', standardHours: 2.0, price: 149.99 });
    createdServiceIds.push(res1.body.id);

    const res2 = await request(app)
      .post('/api/services')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 'TEST-SVC-FILTER-02', name: 'Transmission Rebuild', standardHours: 8.0, price: 999.99 });
    createdServiceIds.push(res2.body.id);
  });

  it('filters by partial code', async () => {
    const res = await request(app)
      .get('/api/services?code=TEST-SVC-FILTER')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    const codes = res.body.map((s: { code: string }) => s.code);
    expect(codes).toContain('TEST-SVC-FILTER-01');
    expect(codes).toContain('TEST-SVC-FILTER-02');
  });

  it('filters by partial name', async () => {
    const res = await request(app)
      .get('/api/services?name=Transmission')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    const names = res.body.map((s: { name: string }) => s.name);
    expect(names).toContain('Transmission Flush');
    expect(names).toContain('Transmission Rebuild');
  });
});

// ─── Part Tests ─────────────────────────────────────────────────────────────────

describe('GET /api/parts — list all parts', () => {
  it('returns 200 and an array for authenticated user', async () => {
    const res = await request(app)
      .get('/api/parts')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });

  it('returns 200 for MECHANIC (GET accessible to all roles)', async () => {
    const res = await request(app)
      .get('/api/parts')
      .set('Authorization', `Bearer ${mechanicToken}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });

  it('returns 401 without token', async () => {
    const res = await request(app).get('/api/parts');
    expect(res.status).toBe(401);
  });
});

describe('POST /api/parts', () => {
  it('creates a part and returns 201', async () => {
    const res = await request(app)
      .post('/api/parts')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        sku: 'TEST-PART-01',
        name: 'Engine Oil 5W-30',
        purchasePrice: 8.99,
        salePrice: 14.99,
      });

    expect(res.status).toBe(201);
    expect(res.body).toHaveProperty('id');
    expect(res.body.sku).toBe('TEST-PART-01');
    expect(res.body.name).toBe('Engine Oil 5W-30');
    expect(res.body.purchasePrice).toBe(8.99);
    expect(res.body.salePrice).toBe(14.99);

    createdPartIds.push(res.body.id);
  });

  it('ADVISOR can create a part', async () => {
    const res = await request(app)
      .post('/api/parts')
      .set('Authorization', `Bearer ${advisorToken}`)
      .send({
        sku: 'TEST-PART-02',
        name: 'Air Filter',
        purchasePrice: 5.99,
        salePrice: 12.99,
      });

    expect(res.status).toBe(201);
    expect(res.body.sku).toBe('TEST-PART-02');

    createdPartIds.push(res.body.id);
  });

  it('returns 409 on duplicate SKU', async () => {
    const res = await request(app)
      .post('/api/parts')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        sku: 'TEST-PART-01',
        name: 'Duplicate Part',
        purchasePrice: 1.0,
        salePrice: 2.0,
      });

    expect(res.status).toBe(409);
    expect(res.body).toHaveProperty('error');
  });

  it('returns 403 when MECHANIC tries to create a part', async () => {
    const res = await request(app)
      .post('/api/parts')
      .set('Authorization', `Bearer ${mechanicToken}`)
      .send({
        sku: 'TEST-PART-MECH',
        name: 'Mechanic Part',
        purchasePrice: 1.0,
        salePrice: 2.0,
      });

    expect(res.status).toBe(403);
    expect(res.body).toHaveProperty('error', 'Forbidden');
  });

  it('returns 400 when sku is missing', async () => {
    const res = await request(app)
      .post('/api/parts')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'No SKU Part', purchasePrice: 1.0, salePrice: 2.0 });

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error', 'Validation error');
    expect(res.body).toHaveProperty('details');
  });

  it('returns 400 when name is missing', async () => {
    const res = await request(app)
      .post('/api/parts')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ sku: 'TEST-PART-NONAME', purchasePrice: 1.0, salePrice: 2.0 });

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error', 'Validation error');
  });

  it('returns 400 when salePrice is negative', async () => {
    const res = await request(app)
      .post('/api/parts')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ sku: 'TEST-PART-NEGPRICE', name: 'Bad Price', purchasePrice: 1.0, salePrice: -5 });

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error', 'Validation error');
  });

  it('returns 401 without token', async () => {
    const res = await request(app)
      .post('/api/parts')
      .send({ sku: 'TEST-PART-NOAUTH', name: 'No Auth', purchasePrice: 1.0, salePrice: 2.0 });

    expect(res.status).toBe(401);
  });
});

describe('GET /api/parts/:id', () => {
  let partId: string;

  beforeAll(async () => {
    const res = await request(app)
      .post('/api/parts')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        sku: 'TEST-PART-03',
        name: 'Brake Pad Set',
        purchasePrice: 25.0,
        salePrice: 49.99,
      });
    partId = res.body.id;
    createdPartIds.push(partId);
  });

  it('returns part by id', async () => {
    const res = await request(app)
      .get(`/api/parts/${partId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.id).toBe(partId);
    expect(res.body.sku).toBe('TEST-PART-03');
    expect(res.body.name).toBe('Brake Pad Set');
  });

  it('MECHANIC can GET part by id', async () => {
    const res = await request(app)
      .get(`/api/parts/${partId}`)
      .set('Authorization', `Bearer ${mechanicToken}`);

    expect(res.status).toBe(200);
    expect(res.body.id).toBe(partId);
  });

  it('returns 404 for non-existent id', async () => {
    const res = await request(app)
      .get('/api/parts/nonexistentid')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(404);
    expect(res.body).toHaveProperty('error', 'Part not found');
  });
});

describe('PATCH /api/parts/:id', () => {
  let partId: string;

  beforeAll(async () => {
    const res = await request(app)
      .post('/api/parts')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        sku: 'TEST-PART-04',
        name: 'Cabin Air Filter',
        purchasePrice: 10.0,
        salePrice: 19.99,
      });
    partId = res.body.id;
    createdPartIds.push(partId);
  });

  it('updates part name', async () => {
    const res = await request(app)
      .patch(`/api/parts/${partId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Cabin Air Filter (Premium)' });

    expect(res.status).toBe(200);
    expect(res.body.name).toBe('Cabin Air Filter (Premium)');
    expect(res.body.sku).toBe('TEST-PART-04');
  });

  it('updates part salePrice', async () => {
    const res = await request(app)
      .patch(`/api/parts/${partId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ salePrice: 24.99 });

    expect(res.status).toBe(200);
    expect(res.body.salePrice).toBe(24.99);
  });

  it('ADVISOR can update a part', async () => {
    const res = await request(app)
      .patch(`/api/parts/${partId}`)
      .set('Authorization', `Bearer ${advisorToken}`)
      .send({ purchasePrice: 12.0 });

    expect(res.status).toBe(200);
    expect(res.body.purchasePrice).toBe(12.0);
  });

  it('returns 409 when updating SKU to existing SKU', async () => {
    const res = await request(app)
      .patch(`/api/parts/${partId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ sku: 'TEST-PART-01' });

    expect(res.status).toBe(409);
    expect(res.body).toHaveProperty('error');
  });

  it('returns 404 for non-existent id', async () => {
    const res = await request(app)
      .patch('/api/parts/nonexistentid')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Nobody' });

    expect(res.status).toBe(404);
  });

  it('returns 403 when MECHANIC tries to update', async () => {
    const res = await request(app)
      .patch(`/api/parts/${partId}`)
      .set('Authorization', `Bearer ${mechanicToken}`)
      .send({ name: 'Mechanic Update' });

    expect(res.status).toBe(403);
  });

  it('returns 400 on invalid update data (negative salePrice)', async () => {
    const res = await request(app)
      .patch(`/api/parts/${partId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ salePrice: -1 });

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error', 'Validation error');
  });
});

describe('DELETE /api/parts/:id', () => {
  let partId: string;

  beforeAll(async () => {
    const res = await request(app)
      .post('/api/parts')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        sku: 'TEST-PART-05',
        name: 'Windshield Wiper Blade',
        purchasePrice: 7.0,
        salePrice: 14.99,
      });
    partId = res.body.id;
    createdPartIds.push(partId);
  });

  describe('when part has line items', () => {
    let customer: { id: string };
    let vehicle: { id: string };
    let workOrder: { id: string };
    let lineItem: { id: string };

    beforeEach(async () => {
      const runId = Date.now().toString();
      customer = await testPrisma.customer.create({
        data: { fullName: 'Test Customer Del Part', phone: `555-DPART-${runId}`, email: `del-part-${runId}@test.com` },
      });
      guardCustomerIds.push(customer.id);
      vehicle = await testPrisma.vehicle.create({
        data: {
          customerId: customer.id,
          make: 'Honda',
          model: 'Civic',
          year: 2021,
          vin: `DEL-PART-${runId}`,
          licensePlate: `DPART-${runId}`,
          mileage: 5000,
          color: 'Blue',
        },
      });
      guardVehicleIds.push(vehicle.id);
      workOrder = await testPrisma.workOrder.create({
        data: {
          vehicleId: vehicle.id,
          advisorId: adminEmployee.id,
          complaint: 'Test Part Delete',
          status: 'APPOINTMENT',
        },
      });
      lineItem = await testPrisma.lineItem.create({
        data: {
          workOrderId: workOrder.id,
          type: 'PART',
          partId: partId,
          quantity: 2,
          unitPrice: 14.99,
          subtotal: 29.98,
        },
      });
    });

    afterEach(async () => {
      await testPrisma.lineItem.deleteMany({ where: { id: lineItem.id } });
      await testPrisma.workOrder.deleteMany({ where: { id: workOrder.id } });
      await testPrisma.vehicle.updateMany({ where: { id: vehicle.id }, data: { deletedAt: new Date() } });
      await testPrisma.customer.updateMany({ where: { id: customer.id }, data: { deletedAt: new Date() } });
    });

    it('returns 409 when part has line items', async () => {
      const res = await request(app)
        .delete(`/api/parts/${partId}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(409);
      expect(res.body.error).toMatch(/referenced/i);
    });

    it('part still exists after rejected delete', async () => {
      await request(app)
        .delete(`/api/parts/${partId}`)
        .set('Authorization', `Bearer ${adminToken}`);
      const res = await request(app)
        .get(`/api/parts/${partId}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
    });
  });

  it('returns 403 when MECHANIC tries to delete', async () => {
    const res = await request(app)
      .delete(`/api/parts/${partId}`)
      .set('Authorization', `Bearer ${mechanicToken}`);

    expect(res.status).toBe(403);
  });

  it('deletes the part and returns { message: "Deleted" }', async () => {
    const res = await request(app)
      .delete(`/api/parts/${partId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('message', 'Deleted');
  });

  it('returns 404 when trying to GET deleted part', async () => {
    const res = await request(app)
      .get(`/api/parts/${partId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(404);
  });

  it('returns 404 when trying to delete again', async () => {
    const res = await request(app)
      .delete(`/api/parts/${partId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(404);
  });
});

describe('GET /api/parts — filter by SKU and name', () => {
  beforeAll(async () => {
    const res1 = await request(app)
      .post('/api/parts')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ sku: 'TEST-PART-FILTER-01', name: 'Coolant Additive', purchasePrice: 3.0, salePrice: 7.99 });
    createdPartIds.push(res1.body.id);

    const res2 = await request(app)
      .post('/api/parts')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ sku: 'TEST-PART-FILTER-02', name: 'Coolant Flush Kit', purchasePrice: 12.0, salePrice: 24.99 });
    createdPartIds.push(res2.body.id);
  });

  it('filters by partial SKU', async () => {
    const res = await request(app)
      .get('/api/parts?sku=TEST-PART-FILTER')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    const skus = res.body.map((p: { sku: string }) => p.sku);
    expect(skus).toContain('TEST-PART-FILTER-01');
    expect(skus).toContain('TEST-PART-FILTER-02');
  });

  it('filters by partial name', async () => {
    const res = await request(app)
      .get('/api/parts?name=Coolant')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    const names = res.body.map((p: { name: string }) => p.name);
    expect(names).toContain('Coolant Additive');
    expect(names).toContain('Coolant Flush Kit');
  });
});
