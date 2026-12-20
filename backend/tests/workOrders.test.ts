import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { PrismaClient, Employee } from '@prisma/client';
import { PrismaLibSql } from '@prisma/adapter-libsql';
import app from '../src/index';

// ─── Test Prisma helper ───────────────────────────────────────────────────────

function createTestPrisma() {
  const url = process.env.DATABASE_URL ?? 'file:./prisma/test.db';
  const adapter = new PrismaLibSql({ url });
  return new PrismaClient({ adapter });
}

const testPrisma = createTestPrisma();

// Unique per-run ID prevents collisions across repeated runs
const runId = Date.now().toString();

// ─── Employee definitions ─────────────────────────────────────────────────────

const testEmployeeDefs = [
  {
    fullName: `WO Admin ${runId}`,
    email: `wo-admin-${runId}@testexample.com`,
    password: 'adminpass123',
    role: 'ADMIN' as const,
    hourlyRate: 50,
  },
  {
    fullName: `WO Advisor ${runId}`,
    email: `wo-advisor-${runId}@testexample.com`,
    password: 'advisorpass123',
    role: 'ADVISOR' as const,
    hourlyRate: 40,
  },
  {
    fullName: `WO Mechanic ${runId}`,
    email: `wo-mechanic-${runId}@testexample.com`,
    password: 'mechanicpass123',
    role: 'MECHANIC' as const,
    hourlyRate: 30,
  },
];

// ─── Shared fixture state ─────────────────────────────────────────────────────

let adminToken: string;
let advisorToken: string;
let mechanicToken: string;
let adminEmployee: Employee;
let advisorEmployee: Employee;
let mechanicEmployee: Employee;
let customerId: string;
let vehicleId: string;

// Track all created work order IDs for afterAll cleanup
const createdWorkOrderIds: (string | undefined)[] = [];

// ─── Helpers ─────────────────────────────────────────────────────────────────

/**
 * Creates a work order directly via DB (for deterministic test setup when
 * we need a specific starting state without going through the HTTP API).
 */
async function createWO(opts?: { mechanicId?: string | null; status?: string }) {
  const wo = await testPrisma.workOrder.create({
    data: {
      vehicleId,
      advisorId: advisorEmployee.id,
      complaint: `WO test complaint ${runId}`,
      mechanicId: opts?.mechanicId ?? undefined,
      status: (opts?.status ?? 'APPOINTMENT') as any,
    },
  });
  createdWorkOrderIds.push(wo.id);
  return wo;
}

// ─── beforeAll / afterAll ─────────────────────────────────────────────────────

beforeAll(async () => {
  // Upsert test employees (safe on repeated runs; unique email per run)
  for (const def of testEmployeeDefs) {
    const passwordHash = await bcrypt.hash(def.password, 10);
    const e = await testPrisma.employee.upsert({
      where: { email: def.email },
      update: { passwordHash },
      create: {
        fullName: def.fullName,
        email: def.email,
        role: def.role,
        hourlyRate: def.hourlyRate,
        passwordHash,
      },
    });
    if (def.role === 'ADMIN') adminEmployee = e;
    else if (def.role === 'ADVISOR') advisorEmployee = e;
    else mechanicEmployee = e;
  }

  // Create a test Customer (soft-deleted in afterAll)
  const customer = await testPrisma.customer.create({
    data: {
      fullName: `WO Customer ${runId}`,
      phone: `9990${runId.slice(-7)}`,
    },
  });
  customerId = customer.id;

  // Create a test Vehicle with a unique VIN (soft-deleted with renamed VIN in afterAll)
  const vehicle = await testPrisma.vehicle.create({
    data: {
      customerId,
      make: 'Honda',
      model: 'Civic',
      year: 2021,
      vin: `WO${runId.slice(-15)}`,
      licensePlate: `WO${runId.slice(-6)}`,
      mileage: 30000,
      color: 'Red',
    },
  });
  vehicleId = vehicle.id;

  // Login all three employees
  const adminLogin = await request(app)
    .post('/api/auth/login')
    .send({ email: `wo-admin-${runId}@testexample.com`, password: 'adminpass123' });
  adminToken = adminLogin.body.token;

  const advisorLogin = await request(app)
    .post('/api/auth/login')
    .send({ email: `wo-advisor-${runId}@testexample.com`, password: 'advisorpass123' });
  advisorToken = advisorLogin.body.token;

  const mechanicLogin = await request(app)
    .post('/api/auth/login')
    .send({ email: `wo-mechanic-${runId}@testexample.com`, password: 'mechanicpass123' });
  mechanicToken = mechanicLogin.body.token;
});

afterAll(async () => {
  // 1. Remove audit logs, line items, then work orders (FK order)
  const validIds = createdWorkOrderIds.filter((id): id is string => typeof id === 'string');
  if (validIds.length > 0) {
    await testPrisma.auditLog.deleteMany({ where: { workOrderId: { in: validIds } } });
    await testPrisma.lineItem.deleteMany({ where: { workOrderId: { in: validIds } } });
    await testPrisma.workOrder.deleteMany({ where: { id: { in: validIds } } });
  }

  // 2. Soft-delete vehicle (CLAUDE.md: never hard-delete Vehicle); rename VIN to free it
  if (vehicleId) {
    await testPrisma.vehicle.update({
      where: { id: vehicleId },
      data: { deletedAt: new Date(), vin: `CLEANED-WO-${vehicleId}` },
    });
  }

  // 3. Soft-delete customer (CLAUDE.md: never hard-delete Customer)
  if (customerId) {
    await testPrisma.customer.update({
      where: { id: customerId },
      data: { deletedAt: new Date() },
    });
  }

  // 4. Remove test employees (Employee hard-delete is permitted)
  for (const def of testEmployeeDefs) {
    await testPrisma.employee.deleteMany({ where: { email: def.email } });
  }

  await testPrisma.$disconnect();
});

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('POST /api/work-orders', () => {
  it('creates a work order with status APPOINTMENT and returns 201', async () => {
    const res = await request(app)
      .post('/api/work-orders')
      .set('Authorization', `Bearer ${advisorToken}`)
      .send({
        vehicleId,
        advisorId: advisorEmployee.id,
        complaint: 'Engine light on',
      });

    expect(res.status).toBe(201);
    expect(res.body).toHaveProperty('id');
    expect(res.body.status).toBe('APPOINTMENT');
    expect(res.body.vehicleId).toBe(vehicleId);
    expect(res.body.complaint).toBe('Engine light on');
    expect(res.body.totalAmount).toBe(0);

    createdWorkOrderIds.push(res.body.id);
  });

  it('ADMIN can create a work order', async () => {
    const res = await request(app)
      .post('/api/work-orders')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        vehicleId,
        advisorId: advisorEmployee.id,
        complaint: 'Brake noise',
      });

    expect(res.status).toBe(201);
    expect(res.body.status).toBe('APPOINTMENT');

    createdWorkOrderIds.push(res.body.id);
  });

  it('returns 403 for MECHANIC role (not allowed to create)', async () => {
    const res = await request(app)
      .post('/api/work-orders')
      .set('Authorization', `Bearer ${mechanicToken}`)
      .send({
        vehicleId,
        advisorId: advisorEmployee.id,
        complaint: 'Flat tire',
      });

    expect(res.status).toBe(403);
  });

  it('returns 400 for missing required fields', async () => {
    const res = await request(app)
      .post('/api/work-orders')
      .set('Authorization', `Bearer ${advisorToken}`)
      .send({ vehicleId }); // missing advisorId and complaint

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error');
  });

  it('returns 401 without token', async () => {
    const res = await request(app)
      .post('/api/work-orders')
      .send({ vehicleId, advisorId: advisorEmployee.id, complaint: 'Test' });

    expect(res.status).toBe(401);
  });
});

describe('GET /api/work-orders', () => {
  it('returns all work orders as an array', async () => {
    const res = await request(app)
      .get('/api/work-orders')
      .set('Authorization', `Bearer ${advisorToken}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });

  it('MECHANIC can list work orders (GET accessible to all roles)', async () => {
    const res = await request(app)
      .get('/api/work-orders')
      .set('Authorization', `Bearer ${mechanicToken}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });

  it('filters by ?status=IN_PROGRESS — returns only in-progress orders', async () => {
    // Create one APPOINTMENT and one IN_PROGRESS work order
    const appointmentWo = await createWO({ status: 'APPOINTMENT' });
    const inProgressWo = await createWO({ status: 'IN_PROGRESS' });

    const res = await request(app)
      .get('/api/work-orders?status=IN_PROGRESS')
      .set('Authorization', `Bearer ${advisorToken}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);

    const ids = res.body.map((wo: { id: string }) => wo.id);
    expect(ids).toContain(inProgressWo.id);
    expect(ids).not.toContain(appointmentWo.id);
  });

  it('filters by ?vehicleId — returns only work orders for that vehicle', async () => {
    const wo = await createWO();

    const res = await request(app)
      .get(`/api/work-orders?vehicleId=${vehicleId}`)
      .set('Authorization', `Bearer ${advisorToken}`);

    expect(res.status).toBe(200);
    const ids = res.body.map((w: { id: string }) => w.id);
    expect(ids).toContain(wo.id);
    // All returned work orders must belong to this vehicle
    for (const item of res.body) {
      expect(item.vehicleId).toBe(vehicleId);
    }
  });

  it('returns 401 without token', async () => {
    const res = await request(app).get('/api/work-orders');
    expect(res.status).toBe(401);
  });
});

describe('GET /api/work-orders/:id', () => {
  it('returns work order with vehicle, advisor, mechanic, lineItems, payments, auditLogs relations', async () => {
    const wo = await createWO({ mechanicId: mechanicEmployee.id });

    const res = await request(app)
      .get(`/api/work-orders/${wo.id}`)
      .set('Authorization', `Bearer ${advisorToken}`);

    expect(res.status).toBe(200);
    expect(res.body.id).toBe(wo.id);
    expect(res.body).toHaveProperty('vehicle');
    expect(res.body.vehicle).not.toBeNull();
    expect(res.body).toHaveProperty('advisor');
    expect(res.body.advisor).not.toBeNull();
    expect(res.body).toHaveProperty('mechanic');
    expect(res.body.mechanic).not.toBeNull();
    expect(Array.isArray(res.body.lineItems)).toBe(true);
    expect(Array.isArray(res.body.payments)).toBe(true);
    expect(Array.isArray(res.body.auditLogs)).toBe(true);
  });

  it('returns 404 for non-existent work order', async () => {
    const res = await request(app)
      .get('/api/work-orders/nonexistent-id-000000')
      .set('Authorization', `Bearer ${advisorToken}`);

    expect(res.status).toBe(404);
  });
});

describe('PATCH /api/work-orders/:id', () => {
  it('updates complaint, diagnosticNotes, and mechanicId', async () => {
    const wo = await createWO();

    const res = await request(app)
      .patch(`/api/work-orders/${wo.id}`)
      .set('Authorization', `Bearer ${advisorToken}`)
      .send({
        complaint: 'Updated complaint',
        diagnosticNotes: 'Found the issue',
        mechanicId: mechanicEmployee.id,
      });

    expect(res.status).toBe(200);
    expect(res.body.complaint).toBe('Updated complaint');
    expect(res.body.diagnosticNotes).toBe('Found the issue');
    expect(res.body.mechanicId).toBe(mechanicEmployee.id);
  });

  it('returns 404 for non-existent work order', async () => {
    const res = await request(app)
      .patch('/api/work-orders/nonexistent-id-000000')
      .set('Authorization', `Bearer ${advisorToken}`)
      .send({ complaint: 'Updated' });

    expect(res.status).toBe(404);
  });

  it('returns 403 for MECHANIC role', async () => {
    const wo = await createWO();

    const res = await request(app)
      .patch(`/api/work-orders/${wo.id}`)
      .set('Authorization', `Bearer ${mechanicToken}`)
      .send({ complaint: 'Updated by mechanic' });

    expect(res.status).toBe(403);
  });
});

describe('POST /api/work-orders/:id/transition', () => {
  it('transitions APPOINTMENT → WORK_ORDER and returns updated work order', async () => {
    const wo = await createWO({ status: 'APPOINTMENT' });

    const res = await request(app)
      .post(`/api/work-orders/${wo.id}/transition`)
      .set('Authorization', `Bearer ${advisorToken}`)
      .send({ targetStatus: 'WORK_ORDER' });

    expect(res.status).toBe(200);
    expect(res.body.id).toBe(wo.id);
    expect(res.body.status).toBe('WORK_ORDER');
  });

  it('returns 400 for invalid transition (skip step)', async () => {
    const wo = await createWO({ status: 'APPOINTMENT' });

    const res = await request(app)
      .post(`/api/work-orders/${wo.id}/transition`)
      .set('Authorization', `Bearer ${advisorToken}`)
      .send({ targetStatus: 'IN_PROGRESS' }); // skip WORK_ORDER

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error');
  });

  it('returns 400 for missing targetStatus', async () => {
    const wo = await createWO();

    const res = await request(app)
      .post(`/api/work-orders/${wo.id}/transition`)
      .set('Authorization', `Bearer ${advisorToken}`)
      .send({});

    expect(res.status).toBe(400);
  });

  it('returns 404 for non-existent work order', async () => {
    const res = await request(app)
      .post('/api/work-orders/nonexistent-id-000000/transition')
      .set('Authorization', `Bearer ${advisorToken}`)
      .send({ targetStatus: 'WORK_ORDER' });

    expect(res.status).toBe(404);
  });

  it('returns 403 for MECHANIC role (transition restricted to ADMIN/ADVISOR in INC-06)', async () => {
    const wo = await createWO({ status: 'WORK_ORDER' });

    const res = await request(app)
      .post(`/api/work-orders/${wo.id}/transition`)
      .set('Authorization', `Bearer ${mechanicToken}`)
      .send({ targetStatus: 'IN_PROGRESS' });

    expect(res.status).toBe(403);
  });
});

describe('POST /api/work-orders/:id/line-items', () => {
  it('creates a line item and updates WorkOrder.totalAmount', async () => {
    const wo = await createWO();

    const res = await request(app)
      .post(`/api/work-orders/${wo.id}/line-items`)
      .set('Authorization', `Bearer ${advisorToken}`)
      .send({
        type: 'SERVICE',
        quantity: 2,
        unitPrice: 50,
      });

    expect(res.status).toBe(201);
    expect(res.body).toHaveProperty('id');
    expect(res.body.quantity).toBe(2);
    expect(res.body.unitPrice).toBe(50);
    expect(res.body.subtotal).toBe(100);
    expect(res.body.workOrderId).toBe(wo.id);

    // Verify totalAmount was updated
    const woUpdated = await testPrisma.workOrder.findUniqueOrThrow({ where: { id: wo.id } });
    expect(woUpdated.totalAmount).toBe(100);

    // Verify AMOUNT_CHANGE AuditLog was written
    const auditLog = await testPrisma.auditLog.findFirst({
      where: { workOrderId: wo.id, action: 'AMOUNT_CHANGE' },
    });
    expect(auditLog).not.toBeNull();
    expect(auditLog!.fromValue).toBe('0');
    expect(auditLog!.toValue).toBe('100');
  });

  it('ADMIN can create a line item', async () => {
    const wo = await createWO();

    const res = await request(app)
      .post(`/api/work-orders/${wo.id}/line-items`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ type: 'PART', quantity: 1, unitPrice: 25 });

    expect(res.status).toBe(201);
    expect(res.body.subtotal).toBe(25);
  });

  it('MECHANIC assigned to work order can add line items', async () => {
    // Create a work order explicitly assigned to the mechanic
    const wo = await createWO({ mechanicId: mechanicEmployee.id });

    const res = await request(app)
      .post(`/api/work-orders/${wo.id}/line-items`)
      .set('Authorization', `Bearer ${mechanicToken}`)
      .send({ type: 'SERVICE', quantity: 1, unitPrice: 80 });

    expect(res.status).toBe(201);
    expect(res.body.subtotal).toBe(80);
  });

  it('MECHANIC NOT assigned to work order gets 403', async () => {
    // Create a work order with NO mechanic assigned (or assigned to someone else)
    const wo = await createWO(); // no mechanicId

    const res = await request(app)
      .post(`/api/work-orders/${wo.id}/line-items`)
      .set('Authorization', `Bearer ${mechanicToken}`)
      .send({ type: 'SERVICE', quantity: 1, unitPrice: 80 });

    expect(res.status).toBe(403);
    expect(res.body.error).toBe('Not assigned to this work order');
  });

  it('returns 400 for validation error (missing quantity)', async () => {
    const wo = await createWO();

    const res = await request(app)
      .post(`/api/work-orders/${wo.id}/line-items`)
      .set('Authorization', `Bearer ${advisorToken}`)
      .send({ type: 'SERVICE', unitPrice: 50 }); // missing quantity

    expect(res.status).toBe(400);
  });

  it('returns 404 for non-existent work order', async () => {
    const res = await request(app)
      .post('/api/work-orders/nonexistent-id-000000/line-items')
      .set('Authorization', `Bearer ${advisorToken}`)
      .send({ type: 'SERVICE', quantity: 1, unitPrice: 50 });

    expect(res.status).toBe(404);
  });
});

describe('PATCH /api/work-orders/:id/line-items/:itemId', () => {
  it('updates quantity and unitPrice, recalculates WorkOrder.totalAmount', async () => {
    const wo = await createWO();
    // Create a line item first
    const createRes = await request(app)
      .post(`/api/work-orders/${wo.id}/line-items`)
      .set('Authorization', `Bearer ${advisorToken}`)
      .send({ type: 'SERVICE', quantity: 1, unitPrice: 100 });
    const itemId: string = createRes.body.id;

    // Now update the quantity
    const patchRes = await request(app)
      .patch(`/api/work-orders/${wo.id}/line-items/${itemId}`)
      .set('Authorization', `Bearer ${advisorToken}`)
      .send({ quantity: 3 });

    expect(patchRes.status).toBe(200);
    expect(patchRes.body.quantity).toBe(3);
    expect(patchRes.body.unitPrice).toBe(100);
    expect(patchRes.body.subtotal).toBe(300);

    // Verify totalAmount recalculated
    const woUpdated = await testPrisma.workOrder.findUniqueOrThrow({ where: { id: wo.id } });
    expect(woUpdated.totalAmount).toBe(300);
  });

  it('MECHANIC assigned to work order can update line items', async () => {
    const wo = await createWO({ mechanicId: mechanicEmployee.id });
    const createRes = await request(app)
      .post(`/api/work-orders/${wo.id}/line-items`)
      .set('Authorization', `Bearer ${advisorToken}`) // advisor creates it
      .send({ type: 'SERVICE', quantity: 1, unitPrice: 60 });
    const itemId: string = createRes.body.id;

    const patchRes = await request(app)
      .patch(`/api/work-orders/${wo.id}/line-items/${itemId}`)
      .set('Authorization', `Bearer ${mechanicToken}`) // mechanic updates it
      .send({ quantity: 2 });

    expect(patchRes.status).toBe(200);
    expect(patchRes.body.quantity).toBe(2);
    expect(patchRes.body.subtotal).toBe(120);
  });

  it('MECHANIC NOT assigned to work order gets 403', async () => {
    const wo = await createWO(); // no mechanic assigned
    const createRes = await request(app)
      .post(`/api/work-orders/${wo.id}/line-items`)
      .set('Authorization', `Bearer ${advisorToken}`)
      .send({ type: 'SERVICE', quantity: 1, unitPrice: 50 });
    const itemId: string = createRes.body.id;

    const res = await request(app)
      .patch(`/api/work-orders/${wo.id}/line-items/${itemId}`)
      .set('Authorization', `Bearer ${mechanicToken}`)
      .send({ quantity: 5 });

    expect(res.status).toBe(403);
    expect(res.body.error).toBe('Not assigned to this work order');
  });

  it('returns 404 for non-existent line item', async () => {
    const wo = await createWO();

    const res = await request(app)
      .patch(`/api/work-orders/${wo.id}/line-items/nonexistent-item-000`)
      .set('Authorization', `Bearer ${advisorToken}`)
      .send({ quantity: 2 });

    expect(res.status).toBe(404);
  });
});

describe('DELETE /api/work-orders/:id/line-items/:itemId', () => {
  it('removes line item and recalculates WorkOrder.totalAmount back to 0', async () => {
    const wo = await createWO();
    // Add a line item
    const createRes = await request(app)
      .post(`/api/work-orders/${wo.id}/line-items`)
      .set('Authorization', `Bearer ${advisorToken}`)
      .send({ type: 'SERVICE', quantity: 2, unitPrice: 75 });
    const itemId: string = createRes.body.id;

    // Verify totalAmount was set
    const woWithItem = await testPrisma.workOrder.findUniqueOrThrow({ where: { id: wo.id } });
    expect(woWithItem.totalAmount).toBe(150);

    // Delete the line item
    const deleteRes = await request(app)
      .delete(`/api/work-orders/${wo.id}/line-items/${itemId}`)
      .set('Authorization', `Bearer ${advisorToken}`);

    expect(deleteRes.status).toBe(200);
    expect(deleteRes.body).toHaveProperty('message', 'Deleted');

    // totalAmount must be recalculated to 0 (no remaining line items)
    const woAfterDelete = await testPrisma.workOrder.findUniqueOrThrow({ where: { id: wo.id } });
    expect(woAfterDelete.totalAmount).toBe(0);
  });

  it('MECHANIC assigned to work order can delete line items', async () => {
    const wo = await createWO({ mechanicId: mechanicEmployee.id });
    const createRes = await request(app)
      .post(`/api/work-orders/${wo.id}/line-items`)
      .set('Authorization', `Bearer ${advisorToken}`)
      .send({ type: 'PART', quantity: 1, unitPrice: 40 });
    const itemId: string = createRes.body.id;

    const res = await request(app)
      .delete(`/api/work-orders/${wo.id}/line-items/${itemId}`)
      .set('Authorization', `Bearer ${mechanicToken}`);

    expect(res.status).toBe(200);
    expect(res.body.message).toBe('Deleted');
  });

  it('MECHANIC NOT assigned to work order gets 403', async () => {
    const wo = await createWO(); // no mechanic
    const createRes = await request(app)
      .post(`/api/work-orders/${wo.id}/line-items`)
      .set('Authorization', `Bearer ${advisorToken}`)
      .send({ type: 'SERVICE', quantity: 1, unitPrice: 50 });
    const itemId: string = createRes.body.id;

    const res = await request(app)
      .delete(`/api/work-orders/${wo.id}/line-items/${itemId}`)
      .set('Authorization', `Bearer ${mechanicToken}`);

    expect(res.status).toBe(403);
    expect(res.body.error).toBe('Not assigned to this work order');
  });

  it('returns 404 for non-existent line item', async () => {
    const wo = await createWO();

    const res = await request(app)
      .delete(`/api/work-orders/${wo.id}/line-items/nonexistent-item-000`)
      .set('Authorization', `Bearer ${advisorToken}`);

    expect(res.status).toBe(404);
  });
});

describe('TotalCalculator — multi-line-item accumulation', () => {
  it('totalAmount equals sum of all line item subtotals after multiple additions', async () => {
    const wo = await createWO();

    // Add two line items
    await request(app)
      .post(`/api/work-orders/${wo.id}/line-items`)
      .set('Authorization', `Bearer ${advisorToken}`)
      .send({ type: 'SERVICE', quantity: 2, unitPrice: 50 }); // 100

    await request(app)
      .post(`/api/work-orders/${wo.id}/line-items`)
      .set('Authorization', `Bearer ${advisorToken}`)
      .send({ type: 'PART', quantity: 3, unitPrice: 20 }); // 60

    const woUpdated = await testPrisma.workOrder.findUniqueOrThrow({ where: { id: wo.id } });
    expect(woUpdated.totalAmount).toBe(160); // 100 + 60
  });
});

describe('POST /api/work-orders — vehicleId and mechanicId validation (Fix 4)', () => {
  it('returns 404 for non-existent vehicleId', async () => {
    const res = await request(app)
      .post('/api/work-orders')
      .set('Authorization', `Bearer ${advisorToken}`)
      .send({
        vehicleId: 'nonexistent-vehicle-00000000',
        complaint: 'Engine light on',
      });

    expect(res.status).toBe(404);
    expect(res.body.error).toBe('Vehicle not found');
  });

  it('returns 404 for soft-deleted vehicleId', async () => {
    // Create a vehicle already soft-deleted
    const tempVehicle = await testPrisma.vehicle.create({
      data: {
        customerId,
        make: 'Ford',
        model: 'Focus',
        year: 2019,
        vin: `SOFTDEL-${runId}`,
        licensePlate: `SDL${runId.slice(-6)}`,
        mileage: 5000,
        color: 'Green',
        deletedAt: new Date(),
      },
    });

    const res = await request(app)
      .post('/api/work-orders')
      .set('Authorization', `Bearer ${advisorToken}`)
      .send({
        vehicleId: tempVehicle.id,
        complaint: 'Oil change',
      });

    expect(res.status).toBe(404);
    expect(res.body.error).toBe('Vehicle not found');

    // Rename VIN to free it up for future runs (soft-delete already applied above)
    await testPrisma.vehicle.update({
      where: { id: tempVehicle.id },
      data: { vin: `CLEANED-${tempVehicle.id}` },
    });
  });

  it('returns 404 for non-existent mechanicId', async () => {
    const res = await request(app)
      .post('/api/work-orders')
      .set('Authorization', `Bearer ${advisorToken}`)
      .send({
        vehicleId,
        complaint: 'Brake noise',
        mechanicId: 'nonexistent-mechanic-00000000',
      });

    expect(res.status).toBe(404);
    expect(res.body.error).toBe('Mechanic not found');
  });
});

describe('PATCH /api/work-orders/:id — mechanicId validation (Fix MAJOR-1)', () => {
  it('returns 404 when mechanicId does not exist on PATCH', async () => {
    const wo = await createWO();
    const res = await request(app)
      .patch(`/api/work-orders/${wo.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ mechanicId: 'nonexistent-mechanic-00000000' });
    expect(res.status).toBe(404);
    expect(res.body.error).toMatch(/mechanic/i);
  });
});

describe('GET /api/work-orders — query param validation (Fix MAJOR-2)', () => {
  it('returns 400 for invalid status query param', async () => {
    const res = await request(app)
      .get('/api/work-orders?status=INVALID_STATUS')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(400);
  });

  it('returns 400 for invalid dateFrom query param', async () => {
    const res = await request(app)
      .get('/api/work-orders?dateFrom=not-a-date')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(400);
  });
});

describe('LineItem immutable status guard (Fix 2)', () => {
  it('returns 409 when adding a line item to a CLOSED work order', async () => {
    const wo = await createWO({ status: 'CLOSED' });

    const res = await request(app)
      .post(`/api/work-orders/${wo.id}/line-items`)
      .set('Authorization', `Bearer ${advisorToken}`)
      .send({ type: 'SERVICE', quantity: 1, unitPrice: 50 });

    expect(res.status).toBe(409);
    expect(res.body.error).toContain('CLOSED');
  });

  it('returns 409 when adding a line item to a PAID work order', async () => {
    const wo = await createWO({ status: 'PAID' });

    const res = await request(app)
      .post(`/api/work-orders/${wo.id}/line-items`)
      .set('Authorization', `Bearer ${advisorToken}`)
      .send({ type: 'PART', quantity: 1, unitPrice: 20 });

    expect(res.status).toBe(409);
    expect(res.body.error).toContain('PAID');
  });

  it('returns 409 when adding a line item to a CANCELLED work order', async () => {
    const wo = await createWO({ status: 'CANCELLED' });

    const res = await request(app)
      .post(`/api/work-orders/${wo.id}/line-items`)
      .set('Authorization', `Bearer ${advisorToken}`)
      .send({ type: 'SERVICE', quantity: 2, unitPrice: 30 });

    expect(res.status).toBe(409);
    expect(res.body.error).toContain('CANCELLED');
  });
});
