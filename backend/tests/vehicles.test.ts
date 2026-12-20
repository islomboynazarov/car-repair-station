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
    fullName: 'VehTest Admin',
    email: 'vehtest-admin@testexample.com',
    password: 'adminpass123',
    role: 'ADMIN' as const,
    hourlyRate: 50,
  },
  {
    fullName: 'VehTest Mechanic',
    email: 'vehtest-mechanic@testexample.com',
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

// Shared customer for all vehicle tests
let sharedCustomerId: string;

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
    .send({ email: 'vehtest-admin@testexample.com', password: 'adminpass123' });
  adminToken = adminLogin.body.token;

  const mechanicLogin = await request(app)
    .post('/api/auth/login')
    .send({ email: 'vehtest-mechanic@testexample.com', password: 'mechanicpass123' });
  mechanicToken = mechanicLogin.body.token;

  // Create a shared customer for vehicle tests
  const custRes = await request(app)
    .post('/api/customers')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ fullName: 'Veh Owner Shared', phone: '+15559990001' });
  sharedCustomerId = custRes.body.id;
  createdCustomerIds.push(sharedCustomerId);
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
      data: { deletedAt: new Date(), vin: `VEH-CLEANED-${id}` },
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

describe('POST /api/vehicles', () => {
  it('creates a vehicle and returns 201', async () => {
    const res = await request(app)
      .post('/api/vehicles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        customerId: sharedCustomerId,
        make: 'Toyota',
        model: 'Camry',
        year: 2021,
        vin: 'VEHTEST0001VINTEST1',
        licensePlate: 'VTEST001',
        mileage: 5000,
        color: 'Silver',
      });

    expect(res.status).toBe(201);
    expect(res.body).toHaveProperty('id');
    expect(res.body.make).toBe('Toyota');
    expect(res.body.model).toBe('Camry');
    expect(res.body.vin).toBe('VEHTEST0001VINTEST1');
    expect(res.body.deletedAt).toBeNull();

    createdVehicleIds.push(res.body.id);
  });

  it('creates a vehicle with optional photoUrl', async () => {
    const res = await request(app)
      .post('/api/vehicles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        customerId: sharedCustomerId,
        make: 'Honda',
        model: 'Civic',
        year: 2019,
        vin: 'VEHTEST0002VINTEST2',
        licensePlate: 'VTEST002',
        mileage: 30000,
        color: 'Red',
        photoUrl: 'https://example.com/car.jpg',
      });

    expect(res.status).toBe(201);
    expect(res.body.photoUrl).toBe('https://example.com/car.jpg');

    createdVehicleIds.push(res.body.id);
  });

  it('returns 409 when duplicate VIN is used', async () => {
    // First create succeeds
    const res1 = await request(app)
      .post('/api/vehicles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        customerId: sharedCustomerId,
        make: 'Ford',
        model: 'Focus',
        year: 2018,
        vin: 'VEHTEST0003DUPVIN01',
        licensePlate: 'VTEST003',
        mileage: 20000,
        color: 'Black',
      });
    expect(res1.status).toBe(201);
    createdVehicleIds.push(res1.body.id);

    // Second create with same VIN returns 409
    const res2 = await request(app)
      .post('/api/vehicles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        customerId: sharedCustomerId,
        make: 'Chevrolet',
        model: 'Cruze',
        year: 2019,
        vin: 'VEHTEST0003DUPVIN01',
        licensePlate: 'VTEST004',
        mileage: 15000,
        color: 'White',
      });

    expect(res2.status).toBe(409);
    expect(res2.body).toHaveProperty('error', 'VIN already exists');
  });

  it('returns 400 when required fields are missing', async () => {
    const res = await request(app)
      .post('/api/vehicles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ customerId: sharedCustomerId, make: 'Toyota' });

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error', 'Validation error');
    expect(res.body).toHaveProperty('details');
  });

  it('returns 400 for invalid year', async () => {
    const res = await request(app)
      .post('/api/vehicles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        customerId: sharedCustomerId,
        make: 'Toyota',
        model: 'Camry',
        year: 1800,
        vin: 'VEHTEST9999INVALID1',
        licensePlate: 'INVTEST',
        mileage: 0,
        color: 'Blue',
      });

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error', 'Validation error');
  });

  it('returns 403 when MECHANIC tries to create a vehicle', async () => {
    const res = await request(app)
      .post('/api/vehicles')
      .set('Authorization', `Bearer ${mechanicToken}`)
      .send({
        customerId: sharedCustomerId,
        make: 'Toyota',
        model: 'Corolla',
        year: 2020,
        vin: 'VEHTEST9998MECHVIN1',
        licensePlate: 'MECHTEST',
        mileage: 1000,
        color: 'Green',
      });

    expect(res.status).toBe(403);
    expect(res.body).toHaveProperty('error', 'Forbidden');
  });

  it('returns 401 when no token is provided', async () => {
    const res = await request(app)
      .post('/api/vehicles')
      .send({
        customerId: sharedCustomerId,
        make: 'Toyota',
        model: 'Corolla',
        year: 2020,
        vin: 'VEHTEST9997NOAUTH1X',
        licensePlate: 'NOAUTH01',
        mileage: 1000,
        color: 'Blue',
      });

    expect(res.status).toBe(401);
  });

  it('returns 404 when customerId does not exist', async () => {
    const res = await request(app)
      .post('/api/vehicles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        customerId: 'nonexistent-customer-id',
        make: 'Toyota',
        model: 'Camry',
        year: 2021,
        vin: 'VEHTEST9996NOCUST1X',
        licensePlate: 'NOCUST01',
        mileage: 0,
        color: 'Blue',
      });

    expect(res.status).toBe(404);
    expect(res.body).toHaveProperty('error', 'Customer not found');
  });

  it('returns 404 when customerId refers to a soft-deleted customer', async () => {
    // Create a customer and then soft-delete it
    const custRes = await request(app)
      .post('/api/customers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ fullName: 'Deleted Cust For Veh', phone: '+15559990099' });
    const deletedCustomerId = custRes.body.id;
    createdCustomerIds.push(deletedCustomerId);

    await request(app)
      .delete(`/api/customers/${deletedCustomerId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    const res = await request(app)
      .post('/api/vehicles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        customerId: deletedCustomerId,
        make: 'Toyota',
        model: 'RAV4',
        year: 2022,
        vin: 'VEHTEST9995DELCUST1',
        licensePlate: 'DELCUST1',
        mileage: 0,
        color: 'White',
      });

    expect(res.status).toBe(404);
    expect(res.body).toHaveProperty('error', 'Customer not found');
  });
});

describe('GET /api/vehicles/:id', () => {
  let vehicleId: string;

  beforeAll(async () => {
    const res = await request(app)
      .post('/api/vehicles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        customerId: sharedCustomerId,
        make: 'Nissan',
        model: 'Altima',
        year: 2022,
        vin: 'VEHTEST0010VINTEST1',
        licensePlate: 'GETTEST1',
        mileage: 2000,
        color: 'Gray',
      });
    vehicleId = res.body.id;
    createdVehicleIds.push(vehicleId);
  });

  it('returns vehicle by id', async () => {
    const res = await request(app)
      .get(`/api/vehicles/${vehicleId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.id).toBe(vehicleId);
    expect(res.body.make).toBe('Nissan');
  });

  it('MECHANIC can read vehicle (GET is allowed)', async () => {
    const res = await request(app)
      .get(`/api/vehicles/${vehicleId}`)
      .set('Authorization', `Bearer ${mechanicToken}`);

    expect(res.status).toBe(200);
    expect(res.body.id).toBe(vehicleId);
  });

  it('returns 404 for non-existent vehicle id', async () => {
    const res = await request(app)
      .get('/api/vehicles/nonexistentid')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(404);
    expect(res.body).toHaveProperty('error', 'Vehicle not found');
  });
});

describe('PATCH /api/vehicles/:id', () => {
  let vehicleId: string;

  beforeAll(async () => {
    const res = await request(app)
      .post('/api/vehicles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        customerId: sharedCustomerId,
        make: 'BMW',
        model: 'X5',
        year: 2020,
        vin: 'VEHTEST0020VINTEST1',
        licensePlate: 'PATCH001',
        mileage: 10000,
        color: 'Blue',
      });
    vehicleId = res.body.id;
    createdVehicleIds.push(vehicleId);
  });

  it('updates vehicle mileage', async () => {
    const res = await request(app)
      .patch(`/api/vehicles/${vehicleId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ mileage: 15000 });

    expect(res.status).toBe(200);
    expect(res.body.mileage).toBe(15000);
    expect(res.body.make).toBe('BMW');
  });

  it('updates vehicle color and licensePlate', async () => {
    const res = await request(app)
      .patch(`/api/vehicles/${vehicleId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ color: 'Black', licensePlate: 'PATCH002' });

    expect(res.status).toBe(200);
    expect(res.body.color).toBe('Black');
    expect(res.body.licensePlate).toBe('PATCH002');
  });

  it('returns 409 when updating vin to an existing vin', async () => {
    // Create another vehicle to test vin conflict
    const other = await request(app)
      .post('/api/vehicles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        customerId: sharedCustomerId,
        make: 'Audi',
        model: 'A4',
        year: 2019,
        vin: 'VEHTEST0021VINTEST2',
        licensePlate: 'PATCH003',
        mileage: 5000,
        color: 'White',
      });
    createdVehicleIds.push(other.body.id);

    const res = await request(app)
      .patch(`/api/vehicles/${vehicleId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ vin: 'VEHTEST0021VINTEST2' });

    expect(res.status).toBe(409);
    expect(res.body).toHaveProperty('error', 'VIN already exists');
  });

  it('returns 404 for non-existent id', async () => {
    const res = await request(app)
      .patch('/api/vehicles/nonexistentid')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ mileage: 20000 });

    expect(res.status).toBe(404);
  });

  it('returns 403 when MECHANIC tries to update', async () => {
    const res = await request(app)
      .patch(`/api/vehicles/${vehicleId}`)
      .set('Authorization', `Bearer ${mechanicToken}`)
      .send({ mileage: 99999 });

    expect(res.status).toBe(403);
  });
});

describe('DELETE /api/vehicles/:id (soft-delete)', () => {
  let vehicleId: string;

  beforeAll(async () => {
    const res = await request(app)
      .post('/api/vehicles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        customerId: sharedCustomerId,
        make: 'Mazda',
        model: 'CX-5',
        year: 2021,
        vin: 'VEHTEST0030VINTEST1',
        licensePlate: 'DEL0001',
        mileage: 7000,
        color: 'Red',
      });
    vehicleId = res.body.id;
    createdVehicleIds.push(vehicleId);
  });

  it('returns 403 when MECHANIC tries to delete', async () => {
    const res = await request(app)
      .delete(`/api/vehicles/${vehicleId}`)
      .set('Authorization', `Bearer ${mechanicToken}`);

    expect(res.status).toBe(403);
  });

  it('soft-deletes the vehicle and returns updated record', async () => {
    const res = await request(app)
      .delete(`/api/vehicles/${vehicleId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.id).toBe(vehicleId);
    expect(res.body.deletedAt).not.toBeNull();
  });

  it('soft-deleted vehicle returns 404 on GET by id', async () => {
    const res = await request(app)
      .get(`/api/vehicles/${vehicleId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(404);
  });

  it('returns 404 when trying to delete an already-deleted vehicle', async () => {
    const res = await request(app)
      .delete(`/api/vehicles/${vehicleId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(404);
  });
});

describe('GET /api/vehicles — search and soft-delete filtering', () => {
  let aliveId: string;
  let deletedId: string;

  beforeAll(async () => {
    const r1 = await request(app)
      .post('/api/vehicles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        customerId: sharedCustomerId,
        make: 'Subaru',
        model: 'Outback',
        year: 2021,
        vin: 'SEARCHALIVEVIN00001',
        licensePlate: 'SRCHPLTALIVE',
        mileage: 3000,
        color: 'Green',
      });
    aliveId = r1.body.id;
    createdVehicleIds.push(aliveId);

    const r2 = await request(app)
      .post('/api/vehicles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        customerId: sharedCustomerId,
        make: 'Mitsubishi',
        model: 'Eclipse',
        year: 2018,
        vin: 'SEARCHDELETEVIN0001',
        licensePlate: 'SRCHPLTDEL',
        mileage: 50000,
        color: 'Purple',
      });
    deletedId = r2.body.id;
    createdVehicleIds.push(deletedId);

    // Soft-delete the second vehicle
    await request(app)
      .delete(`/api/vehicles/${deletedId}`)
      .set('Authorization', `Bearer ${adminToken}`);
  });

  it('list excludes soft-deleted vehicles', async () => {
    const res = await request(app)
      .get('/api/vehicles')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    const ids = res.body.map((v: { id: string }) => v.id);
    expect(ids).toContain(aliveId);
    expect(ids).not.toContain(deletedId);
  });

  it('search by partial VIN returns matching vehicle', async () => {
    const res = await request(app)
      .get('/api/vehicles?vin=SEARCHALIVEVIN')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.length).toBeGreaterThanOrEqual(1);
    const vins = res.body.map((v: { vin: string }) => v.vin);
    expect(vins).toContain('SEARCHALIVEVIN00001');
  });

  it('search by partial VIN does NOT return soft-deleted vehicle', async () => {
    const res = await request(app)
      .get('/api/vehicles?vin=SEARCHDELETEVIN')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    const ids = res.body.map((v: { id: string }) => v.id);
    expect(ids).not.toContain(deletedId);
  });

  it('search by partial licensePlate returns matching vehicle', async () => {
    const res = await request(app)
      .get('/api/vehicles?licensePlate=SRCHPLTALIVE')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.length).toBeGreaterThanOrEqual(1);
    const plates = res.body.map((v: { licensePlate: string }) => v.licensePlate);
    expect(plates).toContain('SRCHPLTALIVE');
  });

  it('MECHANIC can search vehicles (GET is allowed)', async () => {
    const res = await request(app)
      .get('/api/vehicles')
      .set('Authorization', `Bearer ${mechanicToken}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });
});

describe('GET /api/vehicles/:id/history', () => {
  it('returns 501 Not Implemented', async () => {
    const res = await request(app)
      .get('/api/vehicles/someId/history')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(501);
    expect(res.body).toHaveProperty('error', 'Not implemented');
  });
});

describe('GET /api/customers/:id/vehicles via vehicles route', () => {
  let vehicleId: string;

  beforeAll(async () => {
    const res = await request(app)
      .post('/api/vehicles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        customerId: sharedCustomerId,
        make: 'Lexus',
        model: 'RX',
        year: 2023,
        vin: 'VEHTEST0040VINTEST1',
        licensePlate: 'CUSTLINK1',
        mileage: 1000,
        color: 'Gold',
      });
    vehicleId = res.body.id;
    createdVehicleIds.push(vehicleId);
  });

  it('vehicle appears in GET /api/customers/:id/vehicles', async () => {
    const res = await request(app)
      .get(`/api/customers/${sharedCustomerId}/vehicles`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    const ids = res.body.map((v: { id: string }) => v.id);
    expect(ids).toContain(vehicleId);
  });
});
