import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';
import { PrismaLibSql } from '@prisma/adapter-libsql';
import { execSync } from 'child_process';
import path from 'path';
import app from '../src/index';

function createTestPrisma() {
  const url = process.env.DATABASE_URL ?? 'file:./prisma/test.db';
  const adapter = new PrismaLibSql({ url });
  return new PrismaClient({ adapter });
}

const testPrisma = createTestPrisma();

const testEmployees = [
  {
    fullName: 'CustTest Admin',
    email: 'custtest-admin@testexample.com',
    password: 'adminpass123',
    role: 'ADMIN' as const,
    hourlyRate: 50,
  },
  {
    fullName: 'CustTest Mechanic',
    email: 'custtest-mechanic@testexample.com',
    password: 'mechanicpass123',
    role: 'MECHANIC' as const,
    hourlyRate: 30,
  },
];

let adminToken: string;
let mechanicToken: string;

// Track created resource IDs for cleanup
const createdVehicleIds: string[] = [];
const createdCustomerIds: string[] = [];

beforeAll(async () => {
  execSync('npx prisma migrate deploy', {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env },
    stdio: 'pipe',
  });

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

  const adminLogin = await request(app)
    .post('/api/auth/login')
    .send({ email: 'custtest-admin@testexample.com', password: 'adminpass123' });
  adminToken = adminLogin.body.token;

  const mechanicLogin = await request(app)
    .post('/api/auth/login')
    .send({ email: 'custtest-mechanic@testexample.com', password: 'mechanicpass123' });
  mechanicToken = mechanicLogin.body.token;
});

afterAll(async () => {
  // Soft-delete vehicles before customers (FK constraint; hard-delete is prohibited by CLAUDE.md).
  // Filter out any undefined entries that may have been pushed when a POST request failed.
  // Also update each vehicle's vin to a unique cleanup value so the same VINs can be
  // re-inserted on the next test run without hitting the unique-constraint on vin.
  const validVehicleIds = createdVehicleIds.filter((id): id is string => typeof id === 'string');
  for (const id of validVehicleIds) {
    await testPrisma.vehicle.update({
      where: { id },
      data: { deletedAt: new Date(), vin: `CUST-CLEANED-${id}` },
    });
  }
  const validCustomerIds = createdCustomerIds.filter((id): id is string => typeof id === 'string');
  if (validCustomerIds.length > 0) {
    await testPrisma.customer.updateMany({
      where: { id: { in: validCustomerIds } },
      data: { deletedAt: new Date() },
    });
  }
  for (const emp of testEmployees) {
    await testPrisma.employee.deleteMany({ where: { email: emp.email } });
  }
  await testPrisma.$disconnect();
});

describe('POST /api/customers', () => {
  it('creates a customer and returns 201', async () => {
    const res = await request(app)
      .post('/api/customers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ fullName: 'Alice Smith', phone: '+15550001001', email: 'alice@example.com' });

    expect(res.status).toBe(201);
    expect(res.body).toHaveProperty('id');
    expect(res.body.fullName).toBe('Alice Smith');
    expect(res.body.phone).toBe('+15550001001');
    expect(res.body.email).toBe('alice@example.com');
    expect(res.body.deletedAt).toBeNull();

    createdCustomerIds.push(res.body.id);
  });

  it('creates a customer without email field', async () => {
    const res = await request(app)
      .post('/api/customers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ fullName: 'Bob Jones', phone: '+15550001002' });

    expect(res.status).toBe(201);
    expect(res.body.fullName).toBe('Bob Jones');
    expect(res.body.email).toBeNull();

    createdCustomerIds.push(res.body.id);
  });

  it('returns 400 when fullName is missing', async () => {
    const res = await request(app)
      .post('/api/customers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ phone: '+15550001099' });

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error', 'Validation error');
    expect(res.body).toHaveProperty('details');
  });

  it('returns 400 when phone is missing', async () => {
    const res = await request(app)
      .post('/api/customers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ fullName: 'Nobody' });

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error', 'Validation error');
  });

  it('returns 400 when email is invalid format', async () => {
    const res = await request(app)
      .post('/api/customers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ fullName: 'Nobody', phone: '+15550001099', email: 'not-an-email' });

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error', 'Validation error');
  });

  it('returns 403 when MECHANIC tries to create a customer', async () => {
    const res = await request(app)
      .post('/api/customers')
      .set('Authorization', `Bearer ${mechanicToken}`)
      .send({ fullName: 'Mech Customer', phone: '+15550001099' });

    expect(res.status).toBe(403);
    expect(res.body).toHaveProperty('error', 'Forbidden');
  });

  it('returns 401 when no token is provided', async () => {
    const res = await request(app)
      .post('/api/customers')
      .send({ fullName: 'Nobody', phone: '+15550001099' });

    expect(res.status).toBe(401);
  });
});

describe('GET /api/customers/:id', () => {
  let customerId: string;

  beforeAll(async () => {
    const res = await request(app)
      .post('/api/customers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ fullName: 'Carol White', phone: '+15550002001' });
    customerId = res.body.id;
    createdCustomerIds.push(customerId);
  });

  it('returns customer by id', async () => {
    const res = await request(app)
      .get(`/api/customers/${customerId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.id).toBe(customerId);
    expect(res.body.fullName).toBe('Carol White');
  });

  it('returns 200 when MECHANIC reads a customer', async () => {
    const res = await request(app)
      .get(`/api/customers/${customerId}`)
      .set('Authorization', `Bearer ${mechanicToken}`);

    expect(res.status).toBe(200);
    expect(res.body.id).toBe(customerId);
  });

  it('returns 404 for non-existent customer id', async () => {
    const res = await request(app)
      .get('/api/customers/nonexistentid')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(404);
    expect(res.body).toHaveProperty('error', 'Customer not found');
  });
});

describe('PATCH /api/customers/:id', () => {
  let customerId: string;

  beforeAll(async () => {
    const res = await request(app)
      .post('/api/customers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ fullName: 'Dave Brown', phone: '+15550003001' });
    customerId = res.body.id;
    createdCustomerIds.push(customerId);
  });

  it('updates customer fullName', async () => {
    const res = await request(app)
      .patch(`/api/customers/${customerId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ fullName: 'Dave Brown Jr.' });

    expect(res.status).toBe(200);
    expect(res.body.fullName).toBe('Dave Brown Jr.');
    expect(res.body.phone).toBe('+15550003001');
  });

  it('updates customer phone', async () => {
    const res = await request(app)
      .patch(`/api/customers/${customerId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ phone: '+15550003099' });

    expect(res.status).toBe(200);
    expect(res.body.phone).toBe('+15550003099');
  });

  it('updates customer email', async () => {
    const res = await request(app)
      .patch(`/api/customers/${customerId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ email: 'dave@example.com' });

    expect(res.status).toBe(200);
    expect(res.body.email).toBe('dave@example.com');
  });

  it('returns 404 for non-existent id', async () => {
    const res = await request(app)
      .patch('/api/customers/nonexistentid')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ fullName: 'Nobody' });

    expect(res.status).toBe(404);
  });

  it('returns 403 when MECHANIC tries to update', async () => {
    const res = await request(app)
      .patch(`/api/customers/${customerId}`)
      .set('Authorization', `Bearer ${mechanicToken}`)
      .send({ fullName: 'Mech Update' });

    expect(res.status).toBe(403);
  });
});

describe('DELETE /api/customers/:id (soft-delete)', () => {
  let customerId: string;

  beforeAll(async () => {
    const res = await request(app)
      .post('/api/customers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ fullName: 'Eve Deleted', phone: '+15550004001' });
    customerId = res.body.id;
    createdCustomerIds.push(customerId);
  });

  it('returns 403 when MECHANIC tries to delete', async () => {
    const res = await request(app)
      .delete(`/api/customers/${customerId}`)
      .set('Authorization', `Bearer ${mechanicToken}`);

    expect(res.status).toBe(403);
  });

  it('soft-deletes the customer and returns updated record', async () => {
    const res = await request(app)
      .delete(`/api/customers/${customerId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.id).toBe(customerId);
    expect(res.body.deletedAt).not.toBeNull();
  });

  it('soft-deleted customer returns 404 on GET by id', async () => {
    const res = await request(app)
      .get(`/api/customers/${customerId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(404);
  });

  it('returns 404 when trying to delete an already-deleted customer', async () => {
    const res = await request(app)
      .delete(`/api/customers/${customerId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(404);
  });
});

describe('GET /api/customers — search and soft-delete filtering', () => {
  let aliveId: string;
  let deletedId: string;

  beforeAll(async () => {
    const r1 = await request(app)
      .post('/api/customers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ fullName: 'SearchAlive User', phone: '+15550005001' });
    aliveId = r1.body.id;
    createdCustomerIds.push(aliveId);

    const r2 = await request(app)
      .post('/api/customers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ fullName: 'SearchDeleted User', phone: '+15550005002' });
    deletedId = r2.body.id;
    createdCustomerIds.push(deletedId);

    // Soft-delete the second customer
    await request(app)
      .delete(`/api/customers/${deletedId}`)
      .set('Authorization', `Bearer ${adminToken}`);
  });

  it('list excludes soft-deleted customers', async () => {
    const res = await request(app)
      .get('/api/customers')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    const ids = res.body.map((c: { id: string }) => c.id);
    expect(ids).toContain(aliveId);
    expect(ids).not.toContain(deletedId);
  });

  it('search by partial fullName returns matching customer', async () => {
    const res = await request(app)
      .get('/api/customers?name=SearchAlive')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.length).toBeGreaterThanOrEqual(1);
    const names = res.body.map((c: { fullName: string }) => c.fullName);
    expect(names).toContain('SearchAlive User');
  });

  it('search by partial phone returns matching customer', async () => {
    const res = await request(app)
      .get('/api/customers?phone=5550005001')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.length).toBeGreaterThanOrEqual(1);
    const phones = res.body.map((c: { phone: string }) => c.phone);
    expect(phones).toContain('+15550005001');
  });

  it('search by partial name does NOT return soft-deleted customer', async () => {
    const res = await request(app)
      .get('/api/customers?name=SearchDeleted')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    const ids = res.body.map((c: { id: string }) => c.id);
    expect(ids).not.toContain(deletedId);
  });

  it('search by ?fullName= returns matching customer', async () => {
    const res = await request(app)
      .get('/api/customers?fullName=SearchAlive')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.length).toBeGreaterThanOrEqual(1);
    const names = res.body.map((c: { fullName: string }) => c.fullName);
    expect(names).toContain('SearchAlive User');
  });

  it('search by ?fullName= does NOT return soft-deleted customer', async () => {
    const res = await request(app)
      .get('/api/customers?fullName=SearchDeleted')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    const ids = res.body.map((c: { id: string }) => c.id);
    expect(ids).not.toContain(deletedId);
  });

  it('MECHANIC can search customers (GET is allowed)', async () => {
    const res = await request(app)
      .get('/api/customers')
      .set('Authorization', `Bearer ${mechanicToken}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });
});

describe('GET /api/customers/:id/vehicles', () => {
  let customerId: string;
  let vehicleId: string;

  beforeAll(async () => {
    // Create a customer
    const custRes = await request(app)
      .post('/api/customers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ fullName: 'Vehicle Owner', phone: '+15550006001' });
    customerId = custRes.body.id;
    createdCustomerIds.push(customerId);

    // Create a vehicle for that customer
    const vehRes = await request(app)
      .post('/api/vehicles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        customerId,
        make: 'TestMake',
        model: 'TestModel',
        year: 2020,
        vin: 'CUSTTEST0001VIN0001',
        licensePlate: 'CUSTTEST1',
        mileage: 10000,
        color: 'Blue',
      });
    vehicleId = vehRes.body.id;
    createdVehicleIds.push(vehicleId);
  });

  it('returns vehicles for a given customer', async () => {
    const res = await request(app)
      .get(`/api/customers/${customerId}/vehicles`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    const vids = res.body.map((v: { id: string }) => v.id);
    expect(vids).toContain(vehicleId);
  });

  it('returns 404 for non-existent customer', async () => {
    const res = await request(app)
      .get('/api/customers/nonexistentid/vehicles')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(404);
  });

  it('excludes soft-deleted vehicle from customer vehicles list', async () => {
    // Soft-delete the vehicle
    await request(app)
      .delete(`/api/vehicles/${vehicleId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    const res = await request(app)
      .get(`/api/customers/${customerId}/vehicles`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    const vids = res.body.map((v: { id: string }) => v.id);
    expect(vids).not.toContain(vehicleId);
  });

  it('MECHANIC can list customer vehicles (GET is allowed)', async () => {
    const res = await request(app)
      .get(`/api/customers/${customerId}/vehicles`)
      .set('Authorization', `Bearer ${mechanicToken}`);

    expect(res.status).toBe(200);
  });
});
