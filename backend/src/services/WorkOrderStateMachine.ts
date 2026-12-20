import { WorkOrder, Employee, WorkOrderStatus, EmployeeRole, Prisma } from '@prisma/client';
import prisma from '../prisma';
import { AuditLogService } from './AuditLogService';

export class WorkOrderStateMachineError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number = 400
  ) {
    super(message);
    this.name = 'WorkOrderStateMachineError';
  }
}

// Forward transition table (non-ADMIN and default for all forward moves)
const FORWARD_TRANSITIONS: Record<WorkOrderStatus, WorkOrderStatus[]> = {
  APPOINTMENT: ['WORK_ORDER', 'CANCELLED'],
  WORK_ORDER: ['IN_PROGRESS', 'CANCELLED'],
  IN_PROGRESS: ['ON_HOLD', 'READY'],
  ON_HOLD: ['IN_PROGRESS'],
  READY: ['PAID'],
  PAID: ['CLOSED'],
  CLOSED: [],
  CANCELLED: [],
};

// States where CANCELLED is FORBIDDEN (even if present in forward table)
const CANCEL_FORBIDDEN_FROM = new Set<WorkOrderStatus>([
  'IN_PROGRESS',
  'ON_HOLD',
  'READY',
  'PAID',
  'CLOSED',
]);

// Status ordering for backward/rollback detection
// CANCELLED is last so APPOINTMENT -> CANCELLED is a forward (not rollback) transition
const STATUS_ORDER: WorkOrderStatus[] = [
  'APPOINTMENT',
  'WORK_ORDER',
  'IN_PROGRESS',
  'ON_HOLD',
  'READY',
  'PAID',
  'CLOSED',
  'CANCELLED',
];

export class WorkOrderStateMachine {
  static async transition(
    workOrderInput: WorkOrder,
    targetStatus: WorkOrderStatus,
    actor: Employee,
    reason?: string
  ): Promise<WorkOrder> {
    return await prisma.$transaction(async (tx) => {
      // 1. Re-read with a fresh lock inside the transaction so all guards
      //    operate on consistent data, preventing race conditions.
      let workOrder: WorkOrder;
      try {
        workOrder = await tx.workOrder.findUniqueOrThrow({
          where: { id: workOrderInput.id },
        });
      } catch (findErr) {
        if (
          findErr instanceof Prisma.PrismaClientKnownRequestError &&
          findErr.code === 'P2025'
        ) {
          throw new WorkOrderStateMachineError('Work order not found', 404);
        }
        throw findErr;
      }
      const currentStatus = workOrder.status;
      const currentIdx = STATUS_ORDER.indexOf(currentStatus);
      const targetIdx = STATUS_ORDER.indexOf(targetStatus);

      // A transition is a "rollback" only when the target index is lower AND the
      // transition is NOT an explicit entry in the forward table.
      // ON_HOLD → IN_PROGRESS has a lower index but IS in the forward table, so
      // it is treated as a valid forward move — not a rollback.
      const isInForwardTable = FORWARD_TRANSITIONS[currentStatus].includes(targetStatus);
      const isRollback = targetIdx < currentIdx && !isInForwardTable;

      // Step 1: CANCELLED from forbidden states is never allowed (all roles)
      if (targetStatus === 'CANCELLED' && CANCEL_FORBIDDEN_FROM.has(currentStatus)) {
        throw new WorkOrderStateMachineError(
          `Cannot cancel a work order that is already in status '${currentStatus}'. ` +
            `Cancellation is only permitted from APPOINTMENT or WORK_ORDER.`,
          400
        );
      }

      // Step 2 & 3: Rollback (backward move not in forward table) handling
      let action: 'STATUS_CHANGE' | 'ROLLBACK' = 'STATUS_CHANGE';
      if (isRollback) {
        if (actor.role !== EmployeeRole.ADMIN) {
          throw new WorkOrderStateMachineError(
            `Only ADMIN can perform rollback transitions. ` +
              `${currentStatus} → ${targetStatus} is a backward transition.`,
            403
          );
        }
        if (!reason || reason.trim() === '') {
          throw new WorkOrderStateMachineError(
            `A reason is required for admin rollback transitions (${currentStatus} → ${targetStatus}).`,
            400
          );
        }
        action = 'ROLLBACK';
      } else if (!isInForwardTable) {
        // Step 4: Forward move but not in the transition table — invalid skip
        const validNextStates = FORWARD_TRANSITIONS[currentStatus];
        throw new WorkOrderStateMachineError(
          `Invalid transition from '${currentStatus}' to '${targetStatus}'. ` +
            `Allowed next states: [${validNextStates.join(', ') || 'none'}].`,
          400
        );
      }

      // Step 5a: CANCELLED guard — requires a non-empty cancel reason
      if (targetStatus === 'CANCELLED') {
        if (!reason || reason.trim() === '') {
          throw new WorkOrderStateMachineError(
            'A cancelReason is required when cancelling a work order.',
            400
          );
        }
      }

      // Step 5b: PAID guard — outstanding balance must be zero
      if (targetStatus === 'PAID') {
        const balance = workOrder.totalAmount - workOrder.paidAmount;
        if (balance !== 0) {
          throw new WorkOrderStateMachineError(
            `Cannot transition to PAID: outstanding balance of ${balance}. ` +
              `totalAmount=${workOrder.totalAmount}, paidAmount=${workOrder.paidAmount}.`,
            409
          );
        }
      }

      // Step 6: Update with optimistic-lock check to prevent concurrent overwrites.
      //         If the status changed between our re-read and this update, Prisma
      //         will throw P2025 (record not found for the given where clause).
      const updateData: { status: WorkOrderStatus; cancelReason?: string } = {
        status: targetStatus,
      };
      if (targetStatus === 'CANCELLED') {
        updateData.cancelReason = reason;
      }

      let updated: WorkOrder;
      try {
        updated = await tx.workOrder.update({
          where: {
            id: workOrder.id,
            status: currentStatus, // optimistic-lock: fails if concurrently changed
          },
          data: updateData,
        });
      } catch (updateErr) {
        if (
          updateErr instanceof Prisma.PrismaClientKnownRequestError &&
          updateErr.code === 'P2025'
        ) {
          throw new WorkOrderStateMachineError('Concurrent transition detected', 409);
        }
        throw updateErr;
      }

      // Step 7: Write AuditLog inside the same transaction
      await AuditLogService.record(
        tx,
        workOrder.id,
        actor.id,
        action,
        currentStatus,
        targetStatus,
        reason
      );

      return updated;
    });
  }
}
