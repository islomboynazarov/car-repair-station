/**
 * Regression tests for bugs fixed from context/QA_REPORT.md.
 *
 * BUG-02: Backend allows adding/modifying line items on terminal-state work orders
 * BUG-04: Overpayment accepted — boundary case (TC-PAY-12 covers -a and -b already)
 * BUG-07: Customer list card always shows "0 vehicles" (GET /api/customers missing vehicles relation)
 * BUG-08: Work Order detail page shows truncated raw IDs (missing vehicle/advisor/mechanic)
 * BUG-09: Work Orders table Vehicle column shows truncated vehicleId (missing vehicle relation)
 */

process.env.JWT_SECRET = 'test-jwt-secret-bugfix';

import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import request from 'supertest';
import { setupTestDb, teardownTestDb, testPrisma } from '../test-helpers/db';
import app from '../test-helpers/app';
import { hashPassword } from '../utils/password';
import { signToken } from '../utils/jwt';

// Token holders
let adminToken: string;

// Seeded IDs
let adminId: string;
let advisorId: string;
let vehicleId: string;
let serviceId: string;
let partId: string;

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
    data: { fullName: 'BF Test Admin', role: 'ADMIN', hourlyRate: 0, passwordHash: adminHash },
  });
  adminId = admin.id;
  adminToken = signToken({ sub: admin.id, role: 'ADMIN' });

  const advisorHash = await hashPassword('AdvPass456!');
  const advisor = await testPrisma.employee.create({
    data: { fullName: 'BF Test Advisor', role: 'ADVISOR', hourlyRate: 25, passwordHash: advisorHash },
  });
  advisorId = advisor.id;

  // Create customer and vehicle
  const customer = await testPrisma.customer.create({
    data: { fullName: 'BF Test Customer', phone: '+1-555-BF-0001' },
  });

  const vehicle = await testPrisma.vehicle.create({
    data: {
      customerId:   customer.id,
      make:         'Toyota',
      model:        'Corolla',
      year:         2022,
      vin:          'BF-TEST-VIN-00001',
      licensePlate: 'BF001',
      mileage:      15000,
      color:        'White',
    },
  });
  vehicleId = vehicle.id;

  // Create a service and part for line item tests
  const service = await testPrisma.service.create({
    data: {
      code:          'BF-SVC-001',
      name:          'BF Test Service',
      standardHours: 1,
      price:         100,
    },
  });
  serviceId = service.id;

  const part = await testPrisma.part.create({
    data: {
      sku:           'BF-PART-001',
      name:          'BF Test Part',
      purchasePrice: 20,
      salePrice:     40,
    },
  });
  partId = part.id;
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
      mechanicId:  opts.mechanicId ?? null,
      intakeDate:  new Date(),
      complaint:   'BF test complaint',
      status:      opts.status as any,
      totalAmount: opts.totalAmount ?? 0,
      paidAmount:  opts.paidAmount  ?? 0,
    },
  });
  return wo.id;
}

// ---------------------------------------------------------------------------
// BUG-02: Terminal-state line item guard
// ---------------------------------------------------------------------------

describe('BUG-02: Terminal-state line item guard — POST line items', () => {
  it('BUG-02-a: POST line item on a Closed work order returns 409', async () => {
    const woId = await seedWorkOrder({ status: 'Closed' });

    const res = await request(app)
      .post(`/api/work-orders/${woId}/line-items`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ type: 'SERVICE', serviceId, quantity: 1, unitPrice: 100 });

    expect(res.status).toBe(409);
    expect(res.body).toHaveProperty('error');
  });

  it('BUG-02-b: POST line item on a Cancelled work order returns 409', async () => {
    const woId = await seedWorkOrder({ status: 'Cancelled' });

    const res = await request(app)
      .post(`/api/work-orders/${woId}/line-items`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ type: 'SERVICE', serviceId, quantity: 1, unitPrice: 100 });

    expect(res.status).toBe(409);
    expect(res.body).toHaveProperty('error');
  });

  it('BUG-02-c: POST line item on a Paid work order returns 409', async () => {
    const woId = await seedWorkOrder({ status: 'Paid', totalAmount: 0, paidAmount: 0 });

    const res = await request(app)
      .post(`/api/work-orders/${woId}/line-items`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ type: 'SERVICE', serviceId, quantity: 1, unitPrice: 100 });

    expect(res.status).toBe(409);
    expect(res.body).toHaveProperty('error');
  });

  it('BUG-02-f: POST line item on an InProgress work order returns 201 (positive control)', async () => {
    const woId = await seedWorkOrder({ status: 'InProgress' });

    const res = await request(app)
      .post(`/api/work-orders/${woId}/line-items`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ type: 'SERVICE', serviceId, quantity: 1, unitPrice: 100 });

    expect(res.status).toBe(201);
    expect(res.body).toHaveProperty('id');
  });
});

describe('BUG-02: Terminal-state line item guard — PATCH and DELETE', () => {
  it('BUG-02-d: PATCH line item on a Closed work order returns 409', async () => {
    // Create WO in InProgress, add a line item directly, then force it to Closed
    const woId = await seedWorkOrder({ status: 'InProgress' });
    const li = await testPrisma.lineItem.create({
      data: {
        workOrderId: woId,
        type:        'SERVICE',
        serviceId,
        quantity:    1,
        unitPrice:   100,
        subtotal:    100,
      },
    });
    // Force work order to Closed
    await testPrisma.workOrder.update({
      where: { id: woId },
      data:  { status: 'Closed' },
    });

    const res = await request(app)
      .patch(`/api/work-orders/${woId}/line-items/${li.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ quantity: 2 });

    expect(res.status).toBe(409);
    expect(res.body).toHaveProperty('error');
  });

  it('BUG-02-e: DELETE line item on a Closed work order returns 409', async () => {
    const woId = await seedWorkOrder({ status: 'InProgress' });
    const li = await testPrisma.lineItem.create({
      data: {
        workOrderId: woId,
        type:        'PART',
        partId,
        quantity:    1,
        unitPrice:   40,
        subtotal:    40,
      },
    });
    // Force work order to Closed
    await testPrisma.workOrder.update({
      where: { id: woId },
      data:  { status: 'Closed' },
    });

    const res = await request(app)
      .delete(`/api/work-orders/${woId}/line-items/${li.id}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(409);
    expect(res.body).toHaveProperty('error');
  });
});

// ---------------------------------------------------------------------------
// BUG-04: Overpayment guard — boundary case (TC-PAY-12 in payments.test.ts
// already covers the rejection; this adds the exact-balance boundary)
// ---------------------------------------------------------------------------

describe('BUG-04: Overpayment guard — exact-balance boundary (BUG-04-c)', () => {
  it('BUG-04-c: recording a payment equal to the remaining balance succeeds with 201', async () => {
    const woId = await seedWorkOrder({ status: 'InProgress', totalAmount: 150, paidAmount: 50 });

    // Remaining balance = 150 - 50 = 100; payment of exactly 100 must be accepted
    const res = await request(app)
      .post(`/api/work-orders/${woId}/payments`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ amount: 100, method: 'CASH' });

    expect(res.status).toBe(201);

    const wo = await testPrisma.workOrder.findUnique({ where: { id: woId } });
    expect(wo!.paidAmount).toBe(150);
  });
});

// ---------------------------------------------------------------------------
// BUG-07: Customer list includes vehicles relation
// ---------------------------------------------------------------------------

describe('BUG-07: GET /api/customers includes vehicles relation', () => {
  it('BUG-07-a: each customer object in the list has a vehicles array', async () => {
    const res = await request(app)
      .get('/api/customers')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body.length).toBeGreaterThan(0);

    const cust = res.body.find((c: { phone: string }) => c.phone === '+1-555-BF-0001');
    expect(cust).toBeDefined();
    expect(Array.isArray(cust.vehicles)).toBe(true);
  });

  it('BUG-07-b: vehicles array length equals the number of non-deleted vehicles', async () => {
    const res = await request(app)
      .get('/api/customers')
      .set('Authorization', `Bearer ${adminToken}`);

    const cust = res.body.find((c: { phone: string }) => c.phone === '+1-555-BF-0001');
    // The seeded customer has exactly 1 non-deleted vehicle
    expect(cust.vehicles).toHaveLength(1);
  });

  it('BUG-07-c: soft-deleted vehicles are excluded from the vehicles array', async () => {
    // Add a soft-deleted vehicle for the BF customer
    const customer = await testPrisma.customer.findFirst({
      where: { phone: '+1-555-BF-0001' },
    });
    const deletedVehicle = await testPrisma.vehicle.create({
      data: {
        customerId:   customer!.id,
        make:         'Ford',
        model:        'Focus',
        year:         2019,
        vin:          'BF-DEL-VIN-001',
        licensePlate: 'BFDEL01',
        mileage:      30000,
        color:        'Black',
        deletedAt:    new Date(),
      },
    });

    const res = await request(app)
      .get('/api/customers')
      .set('Authorization', `Bearer ${adminToken}`);

    const cust = res.body.find((c: { phone: string }) => c.phone === '+1-555-BF-0001');
    // Still 1: the soft-deleted vehicle is excluded
    expect(cust.vehicles).toHaveLength(1);
    const vehicleIds = cust.vehicles.map((v: { id: string }) => v.id);
    expect(vehicleIds).not.toContain(deletedVehicle.id);
  });
});

// ---------------------------------------------------------------------------
// BUG-08: Work Order detail includes vehicle/advisor/mechanic names
// ---------------------------------------------------------------------------

describe('BUG-08: GET /api/work-orders/:id includes related entity names', () => {
  it('BUG-08-a: response includes vehicle object with make, model, year', async () => {
    const woId = await seedWorkOrder({ status: 'Appointment' });

    const res = await request(app)
      .get(`/api/work-orders/${woId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.vehicle).toBeDefined();
    expect(res.body.vehicle.make).toBe('Toyota');
    expect(res.body.vehicle.model).toBe('Corolla');
    expect(res.body.vehicle.year).toBe(2022);
  });

  it('BUG-08-b: response includes advisor object with fullName', async () => {
    const woId = await seedWorkOrder({ status: 'Appointment' });

    const res = await request(app)
      .get(`/api/work-orders/${woId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.advisor).toBeDefined();
    expect(typeof res.body.advisor.fullName).toBe('string');
    expect(res.body.advisor.fullName.length).toBeGreaterThan(0);
  });

  it('BUG-08-c: response includes mechanic object with fullName when mechanicId is set', async () => {
    // Create a WO with mechanicId pointing to the admin employee
    const wo = await testPrisma.workOrder.create({
      data: {
        vehicleId,
        advisorId,
        mechanicId:  adminId,
        intakeDate:  new Date(),
        complaint:   'BF mechanic test',
        status:      'InProgress',
        totalAmount: 0,
        paidAmount:  0,
      },
    });

    const res = await request(app)
      .get(`/api/work-orders/${wo.id}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.mechanic).toBeDefined();
    expect(res.body.mechanic.fullName).toBe('BF Test Admin');
  });

  it('BUG-08-d: mechanic field is absent (not null-crashing) when mechanicId is null', async () => {
    // Work order with no mechanic assigned
    const woId = await seedWorkOrder({ status: 'Appointment' });

    const res = await request(app)
      .get(`/api/work-orders/${woId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    // mechanic should be undefined or null, not causing a 500 error
    expect(res.body.mechanic === undefined || res.body.mechanic === null).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// BUG-09: Work Order list includes vehicle relation
// ---------------------------------------------------------------------------

describe('BUG-09: GET /api/work-orders includes vehicle relation', () => {
  it('BUG-09-a: each work order in the list includes vehicle object with make, model, year', async () => {
    const woId = await seedWorkOrder({ status: 'InProgress' });

    const res = await request(app)
      .get('/api/work-orders')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);

    const wo = res.body.find((w: { id: string }) => w.id === woId);
    expect(wo).toBeDefined();
    expect(wo.vehicle).toBeDefined();
    expect(wo.vehicle.make).toBe('Toyota');
    expect(wo.vehicle.model).toBe('Corolla');
    expect(wo.vehicle.year).toBe(2022);
  });
});
