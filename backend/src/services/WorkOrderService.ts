/**
 * WorkOrderService — CRUD and line-item management for WorkOrders.
 *
 * Key invariant: every time a LineItem is added, updated, or removed,
 * `WorkOrder.totalAmount` is recomputed as the SUM of all `lineItem.subtotal`
 * values inside a single Prisma transaction and an `AMOUNT_CHANGE` AuditLog
 * row is written.
 *
 * Status transitions are delegated to WorkOrderStateMachine (INC-09).
 * Creating a work order always starts at `Appointment`.
 */

import { PrismaClient, WorkOrderStatus, LineItemType } from '@prisma/client';
import { createEntry } from './AuditLogService';
import * as WorkOrderStateMachine from './WorkOrderStateMachine';
import {
  WorkOrderStatus as SMWorkOrderStatus,
  EmployeeRole as SMEmployeeRole,
} from '../types/workOrder';

// ---------------------------------------------------------------------------
// Interfaces
// ---------------------------------------------------------------------------

export interface CreateWorkOrderData {
  vehicleId: string;
  advisorId: string;
  mechanicId?: string;
  complaint: string;
  diagnosticNotes?: string;
  intakeDate?: Date;
}

export interface ListWorkOrdersFilters {
  status?: WorkOrderStatus;
  mechanicId?: string;
  vehicleId?: string;
  from?: Date;
  to?: Date;
}

export interface UpdateWorkOrderData {
  complaint?: string;
  diagnosticNotes?: string | null;
  mechanicId?: string | null;
  advisorId?: string;
}

export interface AddLineItemData {
  type: LineItemType;
  serviceId?: string;
  partId?: string;
  performerId?: string;
  quantity: number;
  unitPrice: number;
}

export interface UpdateLineItemData {
  quantity?: number;
  unitPrice?: number;
}

// ---------------------------------------------------------------------------
// Helper: throw typed HTTP errors
// ---------------------------------------------------------------------------

function httpError(message: string, statusCode: number): Error {
  const err = new Error(message) as Error & { statusCode: number };
  err.statusCode = statusCode;
  return err;
}

// ---------------------------------------------------------------------------
// Work Order operations
// ---------------------------------------------------------------------------

/**
 * Creates a new WorkOrder with status `Appointment`.
 */
export async function createWorkOrder(
  prisma: PrismaClient,
  data: CreateWorkOrderData,
) {
  return prisma.workOrder.create({
    data: {
      vehicleId:       data.vehicleId,
      advisorId:       data.advisorId,
      mechanicId:      data.mechanicId ?? null,
      intakeDate:      data.intakeDate ?? new Date(),
      complaint:       data.complaint,
      diagnosticNotes: data.diagnosticNotes ?? null,
      status:          'Appointment' as WorkOrderStatus,
      totalAmount:     0,
      paidAmount:      0,
    },
    include: { lineItems: true, payments: true },
  });
}

/**
 * Returns all work orders, optionally filtered by status, mechanicId,
 * vehicleId, or a date range on intakeDate.
 */
export async function listWorkOrders(
  prisma: PrismaClient,
  filters: ListWorkOrdersFilters,
) {
  return prisma.workOrder.findMany({
    where: {
      ...(filters.status     && { status:     filters.status     }),
      ...(filters.mechanicId && { mechanicId: filters.mechanicId }),
      ...(filters.vehicleId  && { vehicleId:  filters.vehicleId  }),
      ...(filters.from || filters.to
        ? {
            intakeDate: {
              ...(filters.from && { gte: filters.from }),
              ...(filters.to   && { lte: filters.to   }),
            },
          }
        : {}),
    },
    include: { lineItems: true, payments: true },
    orderBy: { intakeDate: 'desc' },
  });
}

/**
 * Returns a single WorkOrder with its lineItems and payments.
 * Throws 404 if not found.
 */
export async function getWorkOrderById(prisma: PrismaClient, id: string) {
  const workOrder = await prisma.workOrder.findUnique({
    where: { id },
    include: { lineItems: true, payments: true },
  });
  if (!workOrder) {
    throw httpError(`Work order '${id}' not found`, 404);
  }
  return workOrder;
}

/**
 * Updates editable metadata fields of a WorkOrder.
 * Allowed fields: complaint, diagnosticNotes, mechanicId, advisorId.
 * Throws 404 if not found.
 */
export async function updateWorkOrder(
  prisma: PrismaClient,
  id: string,
  data: UpdateWorkOrderData,
) {
  const existing = await prisma.workOrder.findUnique({ where: { id } });
  if (!existing) {
    throw httpError(`Work order '${id}' not found`, 404);
  }
  return prisma.workOrder.update({
    where: { id },
    data: {
      ...(data.complaint       !== undefined && { complaint:       data.complaint       }),
      ...(data.diagnosticNotes !== undefined && { diagnosticNotes: data.diagnosticNotes }),
      ...(data.mechanicId      !== undefined && { mechanicId:      data.mechanicId      }),
      ...(data.advisorId       !== undefined && { advisorId:       data.advisorId       }),
    },
    include: { lineItems: true, payments: true },
  });
}

// ---------------------------------------------------------------------------
// Line Item operations — all performed inside Prisma transactions
// ---------------------------------------------------------------------------

/**
 * Adds a new LineItem to the WorkOrder, recalculates totalAmount, and
 * writes an AMOUNT_CHANGE AuditLog entry — all inside a single transaction.
 *
 * Returns the updated WorkOrder with its lineItems.
 */
export async function addLineItem(
  prisma: PrismaClient,
  workOrderId: string,
  actorId: string,
  data: AddLineItemData,
) {
  // Verify work order exists before entering the transaction.
  const existing = await prisma.workOrder.findUnique({ where: { id: workOrderId } });
  if (!existing) {
    throw httpError(`Work order '${workOrderId}' not found`, 404);
  }

  const oldTotal = existing.totalAmount;

  return prisma.$transaction(async (tx) => {
    const subtotal = data.quantity * data.unitPrice;

    await tx.lineItem.create({
      data: {
        workOrderId,
        type:        data.type,
        serviceId:   data.serviceId   ?? null,
        partId:      data.partId      ?? null,
        performerId: data.performerId ?? null,
        quantity:    data.quantity,
        unitPrice:   data.unitPrice,
        subtotal,
      },
    });

    // Recalculate totalAmount from all line items
    const agg = await tx.lineItem.aggregate({
      where: { workOrderId },
      _sum: { subtotal: true },
    });
    const newTotal = agg._sum.subtotal ?? 0;

    const updated = await tx.workOrder.update({
      where: { id: workOrderId },
      data:  { totalAmount: newTotal },
      include: { lineItems: true, payments: true },
    });

    await createEntry(tx as unknown as PrismaClient, {
      workOrderId,
      actorId,
      action:    'AMOUNT_CHANGE',
      fromValue: String(oldTotal),
      toValue:   String(newTotal),
    });

    return updated;
  });
}

/**
 * Updates `quantity` and/or `unitPrice` of an existing LineItem,
 * recalculates totalAmount, and writes an AMOUNT_CHANGE AuditLog entry —
 * all inside a single transaction.
 */
export async function updateLineItem(
  prisma: PrismaClient,
  workOrderId: string,
  lineItemId: string,
  actorId: string,
  data: UpdateLineItemData,
) {
  // Verify work order exists
  const workOrder = await prisma.workOrder.findUnique({ where: { id: workOrderId } });
  if (!workOrder) {
    throw httpError(`Work order '${workOrderId}' not found`, 404);
  }

  // Verify line item exists and belongs to this work order
  const lineItem = await prisma.lineItem.findUnique({ where: { id: lineItemId } });
  if (!lineItem || lineItem.workOrderId !== workOrderId) {
    throw httpError(`Line item '${lineItemId}' not found`, 404);
  }

  const oldTotal = workOrder.totalAmount;

  return prisma.$transaction(async (tx) => {
    const newQuantity  = data.quantity  ?? lineItem.quantity;
    const newUnitPrice = data.unitPrice ?? lineItem.unitPrice;
    const newSubtotal  = newQuantity * newUnitPrice;

    await tx.lineItem.update({
      where: { id: lineItemId },
      data:  {
        ...(data.quantity  !== undefined && { quantity:  data.quantity  }),
        ...(data.unitPrice !== undefined && { unitPrice: data.unitPrice }),
        subtotal: newSubtotal,
      },
    });

    // Recalculate totalAmount
    const agg = await tx.lineItem.aggregate({
      where: { workOrderId },
      _sum:  { subtotal: true },
    });
    const newTotal = agg._sum.subtotal ?? 0;

    const updated = await tx.workOrder.update({
      where:   { id: workOrderId },
      data:    { totalAmount: newTotal },
      include: { lineItems: true, payments: true },
    });

    await createEntry(tx as unknown as PrismaClient, {
      workOrderId,
      actorId,
      action:    'AMOUNT_CHANGE',
      fromValue: String(oldTotal),
      toValue:   String(newTotal),
    });

    return updated;
  });
}

// ---------------------------------------------------------------------------
// Status transition — delegates to WorkOrderStateMachine
// ---------------------------------------------------------------------------

/**
 * Main chain order used for rollback detection (must stay in sync with
 * WorkOrderStateMachine's MAIN_CHAIN).
 */
const STATUS_MAIN_CHAIN: WorkOrderStatus[] = [
  'Appointment', 'WorkOrder', 'InProgress', 'Ready', 'Paid', 'Closed',
];

/**
 * Returns true when `target` status is earlier in the main chain than
 * `current`, indicating an admin rollback should be attempted instead of a
 * forward transition.
 *
 * OnHold is treated as equivalent to InProgress (index 2) for rollback
 * detection, matching WorkOrderStateMachine's fromChainIndex() logic.
 * Cancelled and OnHold are never valid rollback targets (not in MAIN_CHAIN).
 */
function isRollback(current: WorkOrderStatus, target: WorkOrderStatus): boolean {
  const currentIdx =
    current === 'OnHold' ? 2 : STATUS_MAIN_CHAIN.indexOf(current);
  const targetIdx = STATUS_MAIN_CHAIN.indexOf(target);

  // Target must be on the main chain
  if (targetIdx === -1) return false;
  // Current must be on the main chain or be OnHold
  if (currentIdx === -1) return false;

  return targetIdx < currentIdx;
}

/**
 * Maps a WorkOrderStateMachine rejection reason string to an HTTP status code.
 *
 * Rules (applied in order):
 *   - reason contains "ADMIN"              → 403 (role / permission error)
 *   - reason contains "cancelReason"       → 400 (missing cancel reason)
 *   - reason contains "reason is required" → 400 (missing rollback reason)
 *   - otherwise                            → 409 (guard failure, terminal, skip)
 */
function mapErrorToStatusCode(reason: string): number {
  if (reason.includes('ADMIN')) return 403;
  if (reason.includes('cancelReason') || reason.includes('reason is required')) return 400;
  return 409;
}

/**
 * Transitions a WorkOrder to `targetStatus` by delegating to
 * WorkOrderStateMachine. Persists the new status and writes a STATUS_CHANGE
 * or ROLLBACK AuditLog entry inside a single Prisma transaction.
 *
 * HTTP error codes are attached to thrown errors via `statusCode`:
 *   404 — work order not found
 *   409 — invalid/blocked transition (skip, terminal, guard failure)
 *   403 — non-ADMIN attempting a rollback
 *   400 — missing cancelReason or rollback reason
 */
export async function transitionStatus(
  prisma: PrismaClient,
  workOrderId: string,
  actorId: string,
  actorRole: SMEmployeeRole,
  targetStatus: WorkOrderStatus,
  opts: { cancelReason?: string; reason?: string },
) {
  const workOrder = await prisma.workOrder.findUnique({
    where: { id: workOrderId },
    include: { lineItems: true, payments: true },
  });
  if (!workOrder) {
    throw httpError(`Work order '${workOrderId}' not found`, 404);
  }

  // Closed is a terminal state — no transitions allowed from it
  if (workOrder.status === 'Closed') {
    throw httpError(
      "Work order is in terminal state 'Closed' and cannot be transitioned",
      409,
    );
  }

  const rollback = isRollback(workOrder.status, targetStatus);
  const auditAction = rollback ? ('ROLLBACK' as const) : ('STATUS_CHANGE' as const);

  let result: WorkOrderStateMachine.TransitionResult;
  if (rollback) {
    result = WorkOrderStateMachine.rollback(
      workOrder.status as SMWorkOrderStatus,
      targetStatus as SMWorkOrderStatus,
      actorRole,
      opts.reason ?? '',
    );
  } else {
    result = WorkOrderStateMachine.transition(
      workOrder.status as SMWorkOrderStatus,
      targetStatus as SMWorkOrderStatus,
      actorRole,
      {
        cancelReason: opts.cancelReason,
        totalAmount:  workOrder.totalAmount,
        paidAmount:   workOrder.paidAmount,
      },
    );
  }

  if (!result.ok) {
    const reason = (result as { ok: false; reason: string }).reason;
    throw httpError(reason, mapErrorToStatusCode(reason));
  }

  // Persist status change and write audit log inside a single transaction
  return prisma.$transaction(async (tx) => {
    const updated = await tx.workOrder.update({
      where: { id: workOrderId },
      data:  {
        status: targetStatus,
        ...(targetStatus === 'Cancelled' && opts.cancelReason !== undefined
          ? { cancelReason: opts.cancelReason }
          : {}),
      },
      include: { lineItems: true, payments: true },
    });

    await createEntry(tx as unknown as PrismaClient, {
      workOrderId,
      actorId,
      action:    auditAction,
      fromValue: workOrder.status,
      toValue:   targetStatus,
      ...(auditAction === 'ROLLBACK' ? { reason: opts.reason } : {}),
    });

    return updated;
  });
}

/**
 * Removes a LineItem, recalculates totalAmount, and writes an AMOUNT_CHANGE
 * AuditLog entry — all inside a single transaction.
 */
export async function removeLineItem(
  prisma: PrismaClient,
  workOrderId: string,
  lineItemId: string,
  actorId: string,
) {
  // Verify work order exists
  const workOrder = await prisma.workOrder.findUnique({ where: { id: workOrderId } });
  if (!workOrder) {
    throw httpError(`Work order '${workOrderId}' not found`, 404);
  }

  // Verify line item exists and belongs to this work order
  const lineItem = await prisma.lineItem.findUnique({ where: { id: lineItemId } });
  if (!lineItem || lineItem.workOrderId !== workOrderId) {
    throw httpError(`Line item '${lineItemId}' not found`, 404);
  }

  const oldTotal = workOrder.totalAmount;

  return prisma.$transaction(async (tx) => {
    await tx.lineItem.delete({ where: { id: lineItemId } });

    // Recalculate totalAmount (may be zero if last item was removed)
    const agg = await tx.lineItem.aggregate({
      where: { workOrderId },
      _sum:  { subtotal: true },
    });
    const newTotal = agg._sum.subtotal ?? 0;

    const updated = await tx.workOrder.update({
      where:   { id: workOrderId },
      data:    { totalAmount: newTotal },
      include: { lineItems: true, payments: true },
    });

    await createEntry(tx as unknown as PrismaClient, {
      workOrderId,
      actorId,
      action:    'AMOUNT_CHANGE',
      fromValue: String(oldTotal),
      toValue:   String(newTotal),
    });

    return updated;
  });
}
