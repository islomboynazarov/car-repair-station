/**
 * Integration tests for AuditLogService.
 *
 * These tests run against a real SQLite test.db (via testPrisma) so that FK
 * constraints on AuditLog.workOrderId are satisfied and the actual Prisma
 * query path is exercised.
 *
 * Pattern: WorkOrderStateMachine stays pure (no DB I/O). After a successful
 * transition() or rollback() call the caller is responsible for persisting the
 * new status and then calling createEntry() — that is exactly what these tests
 * demonstrate.
 */

import { beforeAll, beforeEach, afterAll, describe, expect, it } from 'vitest';
import { setupTestDb, teardownTestDb, testPrisma } from '../test-helpers/db';
import { createEntry } from '../services/AuditLogService';

// IDs of seeded records shared across all tests in this suite.
let workOrderId: string;

// ---------------------------------------------------------------------------
// Seed helpers
// ---------------------------------------------------------------------------

async function seedTestFixtures(): Promise<void> {
  // Employee — used as advisorId (WorkOrder.advisorId is a plain String column
  // with no FK in the schema, but we seed a real row for realism).
  const employee = await testPrisma.employee.create({
    data: {
      fullName:    'Test Advisor',
      role:        'ADVISOR',
      hourlyRate:  25.0,
      passwordHash: '$2b$10$placeholder',
    },
  });

  // Customer — required because Vehicle has a FK to Customer.
  const customer = await testPrisma.customer.create({
    data: {
      fullName: 'Test Customer',
      phone:    '+1-555-0100-audit',
    },
  });

  // Vehicle — required because WorkOrder has a FK to Vehicle.
  const vehicle = await testPrisma.vehicle.create({
    data: {
      customerId:   customer.id,
      make:         'Toyota',
      model:        'Camry',
      year:         2020,
      vin:          'AUDIT-TEST-VIN-001',
      licensePlate: 'AUDIT01',
      mileage:      30000,
      color:        'Silver',
    },
  });

  // WorkOrder — required because AuditLog has a FK to WorkOrder.
  const workOrder = await testPrisma.workOrder.create({
    data: {
      vehicleId:  vehicle.id,
      advisorId:  employee.id,
      intakeDate: new Date('2026-12-18T09:00:00Z'),
      complaint:  'Strange noise from engine',
      status:     'Appointment',
    },
  });

  workOrderId = workOrder.id;
}

async function cleanupTestFixtures(): Promise<void> {
  // Delete in FK-safe order.
  await testPrisma.auditLog.deleteMany();
  await testPrisma.workOrder.deleteMany();
  await testPrisma.vehicle.deleteMany();
  await testPrisma.customer.deleteMany();
  await testPrisma.employee.deleteMany();
}

// ---------------------------------------------------------------------------
// Suite setup / teardown
// ---------------------------------------------------------------------------

beforeAll(async () => {
  await setupTestDb();
  await cleanupTestFixtures(); // ensure a clean slate in case prior runs left data
  await seedTestFixtures();
});

beforeEach(async () => {
  // Remove any AuditLog rows inserted by previous tests so each test starts
  // with a known row count of zero.
  await testPrisma.auditLog.deleteMany();
});

afterAll(async () => {
  await cleanupTestFixtures();
  await teardownTestDb();
});

// ---------------------------------------------------------------------------
// TC-ALS-01: STATUS_CHANGE action
// ---------------------------------------------------------------------------

describe('createEntry — STATUS_CHANGE', () => {
  it('inserts exactly one AuditLog row with correct fromValue, toValue, and actorId', async () => {
    const actorId = 'actor-status-test';

    await createEntry(testPrisma, {
      workOrderId,
      actorId,
      action:    'STATUS_CHANGE',
      fromValue: 'Appointment',
      toValue:   'WorkOrder',
    });

    const rows = await testPrisma.auditLog.findMany({
      where: { workOrderId, actorId },
    });

    expect(rows).toHaveLength(1);

    const row = rows[0];
    expect(row.action).toBe('STATUS_CHANGE');
    expect(row.fromValue).toBe('Appointment');
    expect(row.toValue).toBe('WorkOrder');
    expect(row.actorId).toBe(actorId);
    expect(row.workOrderId).toBe(workOrderId);
    // createdAt is set by Prisma default; verify it is a valid Date.
    expect(row.createdAt).toBeInstanceOf(Date);
    expect(row.reason).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// TC-ALS-02: AMOUNT_CHANGE action
// ---------------------------------------------------------------------------

describe('createEntry — AMOUNT_CHANGE', () => {
  it('inserts a row with numeric string fromValue and toValue', async () => {
    const actorId = 'actor-amount-test';

    await createEntry(testPrisma, {
      workOrderId,
      actorId,
      action:    'AMOUNT_CHANGE',
      fromValue: '0',
      toValue:   '350.50',
    });

    const rows = await testPrisma.auditLog.findMany({
      where: { workOrderId, actorId },
    });

    expect(rows).toHaveLength(1);

    const row = rows[0];
    expect(row.action).toBe('AMOUNT_CHANGE');
    expect(row.fromValue).toBe('0');
    expect(row.toValue).toBe('350.50');
    expect(row.actorId).toBe(actorId);
  });
});

// ---------------------------------------------------------------------------
// TC-ALS-03: ROLLBACK action
// ---------------------------------------------------------------------------

describe('createEntry — ROLLBACK', () => {
  it('inserts a row with a non-null reason', async () => {
    const actorId = 'actor-rollback-test';
    const rollbackReason = 'Customer requested reversal of diagnostic decision';

    await createEntry(testPrisma, {
      workOrderId,
      actorId,
      action:    'ROLLBACK',
      fromValue: 'Ready',
      toValue:   'InProgress',
      reason:    rollbackReason,
    });

    const rows = await testPrisma.auditLog.findMany({
      where: { workOrderId, actorId },
    });

    expect(rows).toHaveLength(1);

    const row = rows[0];
    expect(row.action).toBe('ROLLBACK');
    expect(row.reason).not.toBeNull();
    expect(row.reason).toBe(rollbackReason);
    expect(row.fromValue).toBe('Ready');
    expect(row.toValue).toBe('InProgress');
  });
});

// ---------------------------------------------------------------------------
// TC-ALS-04: Optional fields default to null
// ---------------------------------------------------------------------------

describe('createEntry — optional field defaults', () => {
  it('stores null for omitted fromValue, toValue, and reason', async () => {
    const actorId = 'actor-nulls-test';

    await createEntry(testPrisma, {
      workOrderId,
      actorId,
      action: 'STATUS_CHANGE',
    });

    const row = await testPrisma.auditLog.findFirstOrThrow({
      where: { workOrderId, actorId },
    });

    expect(row.fromValue).toBeNull();
    expect(row.toValue).toBeNull();
    expect(row.reason).toBeNull();
  });
});
