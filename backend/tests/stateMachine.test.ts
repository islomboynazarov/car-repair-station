import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import bcrypt from 'bcryptjs';
import { PrismaClient, WorkOrder, Employee, WorkOrderStatus, Prisma } from '@prisma/client';
import { PrismaLibSql } from '@prisma/adapter-libsql';
import { execSync } from 'child_process';
import path from 'path';
import prisma from '../src/prisma';
import {
  WorkOrderStateMachine,
  WorkOrderStateMachineError,
} from '../src/services/WorkOrderStateMachine';

// ─── Test Prisma helper (LibSQL adapter pattern) ──────────────────────────────

function createTestPrisma() {
  const url = process.env.DATABASE_URL ?? 'file:./prisma/test.db';
  const adapter = new PrismaLibSql({ url });
  return new PrismaClient({ adapter });
}

const testPrisma = createTestPrisma();

// Unique run identifier ensures no VIN/email/phone collisions across runs
const runId = Date.now().toString();

// ─── Employee definitions ─────────────────────────────────────────────────────

const testEmployeeDefs = [
  {
    fullName: `SM Admin ${runId}`,
    email: `sm-admin-${runId}@testexample.com`,
    password: 'adminpass123',
    role: 'ADMIN' as const,
    hourlyRate: 50,
  },
  {
    fullName: `SM Advisor ${runId}`,
    email: `sm-advisor-${runId}@testexample.com`,
    password: 'advisorpass123',
    role: 'ADVISOR' as const,
    hourlyRate: 40,
  },
  {
    fullName: `SM Mechanic ${runId}`,
    email: `sm-mechanic-${runId}@testexample.com`,
    password: 'mechanicpass123',
    role: 'MECHANIC' as const,
    hourlyRate: 30,
  },
];

// ─── Shared fixture state ─────────────────────────────────────────────────────

let adminEmployee: Employee;
let advisorEmployee: Employee;
let mechanicEmployee: Employee;
let customerId: string;
let vehicleId: string;

// Track IDs for afterAll cleanup
const createdWorkOrderIds: (string | undefined)[] = [];
const createdEmployeeIds: (string | undefined)[] = [];

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Create a fresh WorkOrder at the given status.
 * Uses direct DB update to bypass the state machine for test setup.
 */
async function makeWorkOrder(status: WorkOrderStatus = 'APPOINTMENT'): Promise<WorkOrder> {
  const wo = await testPrisma.workOrder.create({
    data: {
      vehicleId,
      advisorId: advisorEmployee.id,
      complaint: `SM-${runId} test complaint`,
      status: 'APPOINTMENT',
    },
  });
  createdWorkOrderIds.push(wo.id);

  if (status !== 'APPOINTMENT') {
    return testPrisma.workOrder.update({
      where: { id: wo.id },
      data: { status },
    });
  }
  return wo;
}

/** Fetch the most recent AuditLog entry for a WorkOrder */
async function getLatestAuditLog(workOrderId: string) {
  const logs = await testPrisma.auditLog.findMany({
    where: { workOrderId },
    orderBy: { createdAt: 'desc' },
  });
  return logs[0] ?? null;
}

// ─── beforeAll / afterAll ─────────────────────────────────────────────────────

beforeAll(async () => {
  execSync('npx prisma migrate deploy', {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env },
    stdio: 'pipe',
  });

  // Upsert test employees (safe on repeated runs; unique email per run avoids conflicts)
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
    createdEmployeeIds.push(e.id);
    if (def.role === 'ADMIN') adminEmployee = e;
    else if (def.role === 'ADVISOR') advisorEmployee = e;
    else mechanicEmployee = e;
  }

  // Create a test Customer
  const customer = await testPrisma.customer.create({
    data: {
      fullName: `SM Customer ${runId}`,
      phone: `55500${runId.slice(-7)}`,
    },
  });
  customerId = customer.id;

  // Create a test Vehicle (VIN is unique per run)
  const vehicle = await testPrisma.vehicle.create({
    data: {
      customerId,
      make: 'Toyota',
      model: 'Camry',
      year: 2020,
      vin: `SM${runId.slice(-15)}`,
      licensePlate: `SM${runId.slice(-6)}`,
      mileage: 50000,
      color: 'Blue',
    },
  });
  vehicleId = vehicle.id;
});

afterAll(async () => {
  // 1. Remove audit logs then work orders created during this run
  const validWorkOrderIds = createdWorkOrderIds.filter(
    (id): id is string => typeof id === 'string'
  );
  if (validWorkOrderIds.length > 0) {
    await testPrisma.auditLog.deleteMany({
      where: { workOrderId: { in: validWorkOrderIds } },
    });
    await testPrisma.workOrder.deleteMany({
      where: { id: { in: validWorkOrderIds } },
    });
  }

  // 2. Soft-delete the vehicle (CLAUDE.md: never hard-delete Vehicle)
  //    Reset vin to a unique collision-free value so the same test VIN is reusable next run.
  if (vehicleId) {
    await testPrisma.vehicle.update({
      where: { id: vehicleId },
      data: { deletedAt: new Date(), vin: `CLEANED-SM-${vehicleId}` },
    });
  }

  // 3. Soft-delete the customer (CLAUDE.md: never hard-delete Customer)
  if (customerId) {
    await testPrisma.customer.update({
      where: { id: customerId },
      data: { deletedAt: new Date() },
    });
  }

  // 4. Remove test employees (Employee hard-delete is permitted)
  const validEmployeeIds = createdEmployeeIds.filter(
    (id): id is string => typeof id === 'string'
  );
  if (validEmployeeIds.length > 0) {
    await testPrisma.employee.deleteMany({
      where: { id: { in: validEmployeeIds } },
    });
  }

  await testPrisma.$disconnect();
});

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('WorkOrderStateMachine', () => {
  // ── Forward transitions ────────────────────────────────────────────────────

  describe('forward transitions', () => {
    it('should transition APPOINTMENT → WORK_ORDER and create a STATUS_CHANGE AuditLog', async () => {
      const wo = await makeWorkOrder('APPOINTMENT');

      const result = await WorkOrderStateMachine.transition(wo, 'WORK_ORDER', advisorEmployee);

      expect(result.status).toBe('WORK_ORDER');

      const log = await getLatestAuditLog(wo.id);
      expect(log).not.toBeNull();
      expect(log!.action).toBe('STATUS_CHANGE');
      expect(log!.fromValue).toBe('APPOINTMENT');
      expect(log!.toValue).toBe('WORK_ORDER');
      expect(log!.actorId).toBe(advisorEmployee.id);
    });

    it('should transition WORK_ORDER → IN_PROGRESS and create a STATUS_CHANGE AuditLog', async () => {
      const wo = await makeWorkOrder('WORK_ORDER');

      const result = await WorkOrderStateMachine.transition(wo, 'IN_PROGRESS', mechanicEmployee);

      expect(result.status).toBe('IN_PROGRESS');

      const log = await getLatestAuditLog(wo.id);
      expect(log!.action).toBe('STATUS_CHANGE');
      expect(log!.fromValue).toBe('WORK_ORDER');
      expect(log!.toValue).toBe('IN_PROGRESS');
      expect(log!.actorId).toBe(mechanicEmployee.id);
    });

    it('should transition IN_PROGRESS → ON_HOLD and create a STATUS_CHANGE AuditLog', async () => {
      const wo = await makeWorkOrder('IN_PROGRESS');

      const result = await WorkOrderStateMachine.transition(wo, 'ON_HOLD', mechanicEmployee);

      expect(result.status).toBe('ON_HOLD');

      const log = await getLatestAuditLog(wo.id);
      expect(log!.action).toBe('STATUS_CHANGE');
      expect(log!.fromValue).toBe('IN_PROGRESS');
      expect(log!.toValue).toBe('ON_HOLD');
    });

    it('should transition ON_HOLD → IN_PROGRESS and create a STATUS_CHANGE AuditLog', async () => {
      const wo = await makeWorkOrder('ON_HOLD');

      const result = await WorkOrderStateMachine.transition(wo, 'IN_PROGRESS', mechanicEmployee);

      expect(result.status).toBe('IN_PROGRESS');

      const log = await getLatestAuditLog(wo.id);
      expect(log!.action).toBe('STATUS_CHANGE');
      expect(log!.fromValue).toBe('ON_HOLD');
      expect(log!.toValue).toBe('IN_PROGRESS');
    });

    it('should transition IN_PROGRESS → READY and create a STATUS_CHANGE AuditLog', async () => {
      const wo = await makeWorkOrder('IN_PROGRESS');

      const result = await WorkOrderStateMachine.transition(wo, 'READY', mechanicEmployee);

      expect(result.status).toBe('READY');

      const log = await getLatestAuditLog(wo.id);
      expect(log!.action).toBe('STATUS_CHANGE');
      expect(log!.fromValue).toBe('IN_PROGRESS');
      expect(log!.toValue).toBe('READY');
    });

    it('should transition READY → PAID when totalAmount === paidAmount === 0', async () => {
      const wo = await makeWorkOrder('READY');
      // Default WorkOrder has totalAmount=0, paidAmount=0 (from schema defaults)

      const result = await WorkOrderStateMachine.transition(wo, 'PAID', advisorEmployee);

      expect(result.status).toBe('PAID');

      const log = await getLatestAuditLog(wo.id);
      expect(log!.action).toBe('STATUS_CHANGE');
      expect(log!.fromValue).toBe('READY');
      expect(log!.toValue).toBe('PAID');
    });

    it('should transition PAID → CLOSED and create a STATUS_CHANGE AuditLog', async () => {
      const wo = await makeWorkOrder('PAID');

      const result = await WorkOrderStateMachine.transition(wo, 'CLOSED', advisorEmployee);

      expect(result.status).toBe('CLOSED');

      const log = await getLatestAuditLog(wo.id);
      expect(log!.action).toBe('STATUS_CHANGE');
      expect(log!.fromValue).toBe('PAID');
      expect(log!.toValue).toBe('CLOSED');
    });
  });

  // ── CANCELLED transitions ──────────────────────────────────────────────────

  describe('CANCELLED transitions', () => {
    it('should transition APPOINTMENT → CANCELLED with a cancelReason (stored on WorkOrder)', async () => {
      const wo = await makeWorkOrder('APPOINTMENT');

      const result = await WorkOrderStateMachine.transition(
        wo,
        'CANCELLED',
        advisorEmployee,
        'Customer no-show'
      );

      expect(result.status).toBe('CANCELLED');
      expect(result.cancelReason).toBe('Customer no-show');

      const log = await getLatestAuditLog(wo.id);
      expect(log!.action).toBe('STATUS_CHANGE');
      expect(log!.fromValue).toBe('APPOINTMENT');
      expect(log!.toValue).toBe('CANCELLED');
      expect(log!.reason).toBe('Customer no-show');
    });

    it('should transition WORK_ORDER → CANCELLED with a cancelReason', async () => {
      const wo = await makeWorkOrder('WORK_ORDER');

      const result = await WorkOrderStateMachine.transition(
        wo,
        'CANCELLED',
        advisorEmployee,
        'Parts unavailable'
      );

      expect(result.status).toBe('CANCELLED');
      expect(result.cancelReason).toBe('Parts unavailable');

      const log = await getLatestAuditLog(wo.id);
      expect(log!.action).toBe('STATUS_CHANGE');
      expect(log!.fromValue).toBe('WORK_ORDER');
      expect(log!.toValue).toBe('CANCELLED');
    });

    it('should REJECT APPOINTMENT → CANCELLED without a cancelReason', async () => {
      const wo = await makeWorkOrder('APPOINTMENT');

      await expect(
        WorkOrderStateMachine.transition(wo, 'CANCELLED', advisorEmployee)
      ).rejects.toThrow(WorkOrderStateMachineError);
    });

    it('should REJECT IN_PROGRESS → CANCELLED (forbidden state — even with reason)', async () => {
      const wo = await makeWorkOrder('IN_PROGRESS');

      await expect(
        WorkOrderStateMachine.transition(wo, 'CANCELLED', advisorEmployee, 'cancel reason')
      ).rejects.toThrow(WorkOrderStateMachineError);
    });

    it('should REJECT ON_HOLD → CANCELLED (forbidden state)', async () => {
      const wo = await makeWorkOrder('ON_HOLD');

      await expect(
        WorkOrderStateMachine.transition(wo, 'CANCELLED', adminEmployee, 'cancel reason')
      ).rejects.toThrow(WorkOrderStateMachineError);
    });

    it('should REJECT READY → CANCELLED (forbidden state)', async () => {
      const wo = await makeWorkOrder('READY');

      await expect(
        WorkOrderStateMachine.transition(wo, 'CANCELLED', adminEmployee, 'cancel reason')
      ).rejects.toThrow(WorkOrderStateMachineError);
    });

    it('should REJECT PAID → CANCELLED (forbidden state)', async () => {
      const wo = await makeWorkOrder('PAID');

      await expect(
        WorkOrderStateMachine.transition(wo, 'CANCELLED', adminEmployee, 'cancel reason')
      ).rejects.toThrow(WorkOrderStateMachineError);
    });

    it('should REJECT CLOSED → CANCELLED (forbidden state)', async () => {
      const wo = await makeWorkOrder('CLOSED');

      await expect(
        WorkOrderStateMachine.transition(wo, 'CANCELLED', adminEmployee, 'cancel reason')
      ).rejects.toThrow(WorkOrderStateMachineError);
    });
  });

  // ── Skip (invalid forward) transitions ────────────────────────────────────

  describe('skip transitions', () => {
    it('should REJECT APPOINTMENT → IN_PROGRESS (1-step skip)', async () => {
      const wo = await makeWorkOrder('APPOINTMENT');

      await expect(
        WorkOrderStateMachine.transition(wo, 'IN_PROGRESS', advisorEmployee)
      ).rejects.toThrow(WorkOrderStateMachineError);
    });

    it('should REJECT APPOINTMENT → READY (multi-step skip)', async () => {
      const wo = await makeWorkOrder('APPOINTMENT');

      await expect(
        WorkOrderStateMachine.transition(wo, 'READY', advisorEmployee)
      ).rejects.toThrow(WorkOrderStateMachineError);
    });

    it('should REJECT APPOINTMENT → PAID (multi-step skip)', async () => {
      const wo = await makeWorkOrder('APPOINTMENT');

      await expect(
        WorkOrderStateMachine.transition(wo, 'PAID', advisorEmployee)
      ).rejects.toThrow(WorkOrderStateMachineError);
    });

    it('should REJECT WORK_ORDER → READY (skip over IN_PROGRESS)', async () => {
      const wo = await makeWorkOrder('WORK_ORDER');

      await expect(
        WorkOrderStateMachine.transition(wo, 'READY', advisorEmployee)
      ).rejects.toThrow(WorkOrderStateMachineError);
    });

    it('should REJECT non-ADMIN transitions from terminal CLOSED state', async () => {
      const wo = await makeWorkOrder('CLOSED');

      await expect(
        WorkOrderStateMachine.transition(wo, 'PAID', advisorEmployee)
      ).rejects.toThrow(WorkOrderStateMachineError);
    });

    it('should REJECT non-ADMIN transitions from terminal CANCELLED state', async () => {
      const wo = await makeWorkOrder('CANCELLED');

      await expect(
        WorkOrderStateMachine.transition(wo, 'APPOINTMENT', advisorEmployee)
      ).rejects.toThrow(WorkOrderStateMachineError);
    });

    it('error message shows "none" for terminal state with no valid forward transitions (CLOSED → CLOSED)', async () => {
      // CLOSED → CLOSED: same status index (not a rollback), and FORWARD_TRANSITIONS[CLOSED] = []
      // so validNextStates.join(', ') is '' which falls back to 'none' in the error message.
      const wo = await makeWorkOrder('CLOSED');

      const error = await WorkOrderStateMachine.transition(
        wo, 'CLOSED', adminEmployee, 'some reason'
      ).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(WorkOrderStateMachineError);
      expect((error as WorkOrderStateMachineError).message).toContain('none');
    });
  });

  // ── PAID balance guard ────────────────────────────────────────────────────

  describe('PAID guard', () => {
    it('should REJECT READY → PAID when totalAmount > paidAmount (statusCode 409)', async () => {
      const wo = await makeWorkOrder('READY');
      // Set an outstanding balance
      await testPrisma.workOrder.update({
        where: { id: wo.id },
        data: { totalAmount: 500, paidAmount: 200 },
      });
      const freshWo = await testPrisma.workOrder.findUniqueOrThrow({
        where: { id: wo.id },
      });

      const error = await WorkOrderStateMachine.transition(
        freshWo,
        'PAID',
        advisorEmployee
      ).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(WorkOrderStateMachineError);
      expect((error as WorkOrderStateMachineError).statusCode).toBe(409);
    });

    it('should ALLOW READY → PAID when totalAmount === paidAmount (non-zero balanced)', async () => {
      const wo = await makeWorkOrder('READY');
      await testPrisma.workOrder.update({
        where: { id: wo.id },
        data: { totalAmount: 300, paidAmount: 300 },
      });
      const freshWo = await testPrisma.workOrder.findUniqueOrThrow({
        where: { id: wo.id },
      });

      const result = await WorkOrderStateMachine.transition(freshWo, 'PAID', advisorEmployee);

      expect(result.status).toBe('PAID');
    });
  });

  // ── Admin rollback ────────────────────────────────────────────────────────

  describe('admin rollback', () => {
    it('should allow ADMIN to roll back PAID → IN_PROGRESS with reason and write ROLLBACK AuditLog', async () => {
      const wo = await makeWorkOrder('PAID');

      const result = await WorkOrderStateMachine.transition(
        wo,
        'IN_PROGRESS',
        adminEmployee,
        'Work needs to be redone'
      );

      expect(result.status).toBe('IN_PROGRESS');

      const log = await getLatestAuditLog(wo.id);
      expect(log!.action).toBe('ROLLBACK');
      expect(log!.fromValue).toBe('PAID');
      expect(log!.toValue).toBe('IN_PROGRESS');
      expect(log!.reason).toBe('Work needs to be redone');
      expect(log!.actorId).toBe(adminEmployee.id);
    });

    it('should allow ADMIN to roll back CLOSED → APPOINTMENT with reason', async () => {
      const wo = await makeWorkOrder('CLOSED');

      const result = await WorkOrderStateMachine.transition(
        wo,
        'APPOINTMENT',
        adminEmployee,
        'Customer requested reopen'
      );

      expect(result.status).toBe('APPOINTMENT');

      const log = await getLatestAuditLog(wo.id);
      expect(log!.action).toBe('ROLLBACK');
      expect(log!.fromValue).toBe('CLOSED');
      expect(log!.toValue).toBe('APPOINTMENT');
      expect(log!.reason).toBe('Customer requested reopen');
    });

    it('should REJECT ADMIN rollback when no reason is provided', async () => {
      const wo = await makeWorkOrder('PAID');

      await expect(
        WorkOrderStateMachine.transition(wo, 'IN_PROGRESS', adminEmployee)
      ).rejects.toThrow(WorkOrderStateMachineError);
    });

    it('should REJECT ADMIN rollback when reason is an empty/whitespace string', async () => {
      const wo = await makeWorkOrder('PAID');

      await expect(
        WorkOrderStateMachine.transition(wo, 'IN_PROGRESS', adminEmployee, '   ')
      ).rejects.toThrow(WorkOrderStateMachineError);
    });
  });

  // ── Non-admin rollback attempts ───────────────────────────────────────────

  describe('non-admin rollback attempts', () => {
    it('should REJECT ADVISOR attempting PAID → IN_PROGRESS (backward transition)', async () => {
      const wo = await makeWorkOrder('PAID');

      const error = await WorkOrderStateMachine.transition(
        wo, 'IN_PROGRESS', advisorEmployee, 'some reason'
      ).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(WorkOrderStateMachineError);
      expect((error as WorkOrderStateMachineError).statusCode).toBe(403);
    });

    it('should REJECT MECHANIC attempting PAID → IN_PROGRESS (backward transition)', async () => {
      const wo = await makeWorkOrder('PAID');

      const error = await WorkOrderStateMachine.transition(
        wo, 'IN_PROGRESS', mechanicEmployee, 'some reason'
      ).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(WorkOrderStateMachineError);
      expect((error as WorkOrderStateMachineError).statusCode).toBe(403);
    });

    it('should REJECT ADVISOR attempting WORK_ORDER → APPOINTMENT (backward transition)', async () => {
      const wo = await makeWorkOrder('WORK_ORDER');

      const error = await WorkOrderStateMachine.transition(
        wo, 'APPOINTMENT', advisorEmployee, 'some reason'
      ).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(WorkOrderStateMachineError);
      expect((error as WorkOrderStateMachineError).statusCode).toBe(403);
    });
  });

  // ── Error handling & edge cases ───────────────────────────────────────────
  // NOTE: Real-DB tests run first (before any vi.spyOn calls), because spying on
  // prisma.$transaction with PrismaLibSql adapter may leave the client in an
  // inconsistent state after mockRestore() on some Node.js versions.

  describe('error handling', () => {
    // ── Real-DB tests (no spying) — must run before mock tests ──────────────

    describe('missing work order (404)', () => {
      it('throws 404 for unknown workOrder id', async () => {
        // Use a real work order object as a template to get the correct shape,
        // then override the id with a non-existent one.
        const realWo = await makeWorkOrder('APPOINTMENT');
        const fakeWorkOrder = { ...realWo, id: 'nonexistent-id-00000000' };

        const error = await WorkOrderStateMachine.transition(
          fakeWorkOrder, 'WORK_ORDER', adminEmployee
        ).catch((e: unknown) => e);

        expect(error).toBeInstanceOf(WorkOrderStateMachineError);
        expect((error as WorkOrderStateMachineError).statusCode).toBe(404);
      });
    });

    describe('stale-snapshot guard', () => {
      it('uses DB status, not stale workOrderInput.status, for guard evaluation', async () => {
        // DB has IN_PROGRESS; stale snapshot claims APPOINTMENT.
        // APPOINTMENT → CANCELLED (with reason) would succeed using the stale status,
        // but IN_PROGRESS → CANCELLED is forbidden by CANCEL_FORBIDDEN_FROM, so it must fail.
        const wo = await makeWorkOrder('IN_PROGRESS');
        const staleWorkOrder = { ...wo, status: 'APPOINTMENT' as WorkOrderStatus };

        const error = await WorkOrderStateMachine.transition(
          staleWorkOrder, 'CANCELLED', advisorEmployee, 'cancel reason'
        ).catch((e: unknown) => e);

        expect(error).toBeInstanceOf(WorkOrderStateMachineError);
        // Error message must reference the DB status IN_PROGRESS, proving it was re-read
        expect((error as WorkOrderStateMachineError).message).toContain('IN_PROGRESS');
      });
    });

    // ── Mock-based tests (vi.spyOn on prisma.$transaction) ──────────────────
    // These cover branches unreachable with real SQLite (concurrent updates, DB errors).

    describe('missing work order - error passthrough', () => {
      it('re-throws non-P2025 errors from findUniqueOrThrow', async () => {
        const wo = await makeWorkOrder('APPOINTMENT');
        const dbError = new Error('Database connection lost');

        const spy = vi.spyOn(prisma as any, '$transaction').mockImplementationOnce(
          async (fn: any) => fn({
            workOrder: {
              findUniqueOrThrow: vi.fn().mockRejectedValueOnce(dbError),
              update: vi.fn(),
            },
            auditLog: { create: vi.fn() },
          })
        );

        const error = await WorkOrderStateMachine.transition(
          wo, 'WORK_ORDER', advisorEmployee
        ).catch((e: unknown) => e);

        expect(error).toBe(dbError);
        expect(error).not.toBeInstanceOf(WorkOrderStateMachineError);

        spy.mockRestore();
      });
    });

    describe('concurrent transition (optimistic lock)', () => {
      it('detects concurrent transition — P2025 on update returns statusCode 409', async () => {
        const wo = await makeWorkOrder('IN_PROGRESS');

        const p2025Error = new Prisma.PrismaClientKnownRequestError(
          'Record to update not found.',
          { code: 'P2025', clientVersion: '7.0.0' }
        );

        const spy = vi.spyOn(prisma as any, '$transaction').mockImplementationOnce(
          async (fn: any) => fn({
            workOrder: {
              findUniqueOrThrow: vi.fn().mockResolvedValueOnce({ ...wo }),
              update: vi.fn().mockRejectedValueOnce(p2025Error),
            },
            auditLog: { create: vi.fn().mockResolvedValueOnce({}) },
          })
        );

        const error = await WorkOrderStateMachine.transition(
          wo, 'ON_HOLD', mechanicEmployee
        ).catch((e: unknown) => e);

        expect(error).toBeInstanceOf(WorkOrderStateMachineError);
        expect((error as WorkOrderStateMachineError).statusCode).toBe(409);

        spy.mockRestore();
      });

      it('re-throws non-P2025 errors from update', async () => {
        const wo = await makeWorkOrder('IN_PROGRESS');
        const dbError = new Error('Unexpected database error');

        const spy = vi.spyOn(prisma as any, '$transaction').mockImplementationOnce(
          async (fn: any) => fn({
            workOrder: {
              findUniqueOrThrow: vi.fn().mockResolvedValueOnce({ ...wo }),
              update: vi.fn().mockRejectedValueOnce(dbError),
            },
            auditLog: { create: vi.fn().mockResolvedValueOnce({}) },
          })
        );

        const error = await WorkOrderStateMachine.transition(
          wo, 'ON_HOLD', mechanicEmployee
        ).catch((e: unknown) => e);

        expect(error).toBe(dbError);
        expect(error).not.toBeInstanceOf(WorkOrderStateMachineError);

        spy.mockRestore();
      });
    });
  });
});
