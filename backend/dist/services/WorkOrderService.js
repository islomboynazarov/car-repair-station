"use strict";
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
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.createWorkOrder = createWorkOrder;
exports.listWorkOrders = listWorkOrders;
exports.getWorkOrderById = getWorkOrderById;
exports.updateWorkOrder = updateWorkOrder;
exports.addLineItem = addLineItem;
exports.updateLineItem = updateLineItem;
exports.transitionStatus = transitionStatus;
exports.removeLineItem = removeLineItem;
const AuditLogService_1 = require("./AuditLogService");
const WorkOrderStateMachine = __importStar(require("./WorkOrderStateMachine"));
const httpError_1 = require("../utils/httpError");
// ---------------------------------------------------------------------------
// Work Order operations
// ---------------------------------------------------------------------------
/**
 * Creates a new WorkOrder with status `Appointment`.
 */
async function createWorkOrder(prisma, data) {
    return prisma.workOrder.create({
        data: {
            vehicleId: data.vehicleId,
            advisorId: data.advisorId,
            mechanicId: data.mechanicId ?? null,
            intakeDate: data.intakeDate ?? new Date(),
            complaint: data.complaint,
            diagnosticNotes: data.diagnosticNotes ?? null,
            status: 'Appointment',
            totalAmount: 0,
            paidAmount: 0,
        },
        include: { lineItems: true, payments: true },
    });
}
/**
 * Returns all work orders, optionally filtered by status, mechanicId,
 * vehicleId, or a date range on intakeDate.
 */
async function listWorkOrders(prisma, filters) {
    return prisma.workOrder.findMany({
        where: {
            ...(filters.status && { status: filters.status }),
            ...(filters.mechanicId && { mechanicId: filters.mechanicId }),
            ...(filters.vehicleId && { vehicleId: filters.vehicleId }),
            ...(filters.from || filters.to
                ? {
                    intakeDate: {
                        ...(filters.from && { gte: filters.from }),
                        ...(filters.to && { lte: filters.to }),
                    },
                }
                : {}),
        },
        include: {
            lineItems: true,
            payments: true,
            vehicle: { select: { make: true, model: true, year: true } },
        },
        orderBy: { intakeDate: 'desc' },
    });
}
/**
 * Returns a single WorkOrder with its lineItems and payments.
 * Throws 404 if not found.
 */
async function getWorkOrderById(prisma, id) {
    const workOrder = await prisma.workOrder.findUnique({
        where: { id },
        include: {
            lineItems: true,
            payments: true,
            vehicle: { select: { make: true, model: true, year: true } },
        },
    });
    if (!workOrder) {
        throw (0, httpError_1.httpError)(`Work order '${id}' not found`, 404);
    }
    // Fetch advisor and mechanic names from Employee table (they are plain string FK, not Prisma relations)
    const [advisor, mechanic] = await Promise.all([
        prisma.employee.findUnique({
            where: { id: workOrder.advisorId },
            select: { fullName: true },
        }),
        workOrder.mechanicId
            ? prisma.employee.findUnique({
                where: { id: workOrder.mechanicId },
                select: { fullName: true },
            })
            : Promise.resolve(null),
    ]);
    return {
        ...workOrder,
        advisor: advisor ?? undefined,
        mechanic: mechanic ?? undefined,
    };
}
/**
 * Updates editable metadata fields of a WorkOrder.
 * Allowed fields: complaint, diagnosticNotes, mechanicId, advisorId.
 * Throws 404 if not found.
 */
async function updateWorkOrder(prisma, id, data) {
    const existing = await prisma.workOrder.findUnique({ where: { id } });
    if (!existing) {
        throw (0, httpError_1.httpError)(`Work order '${id}' not found`, 404);
    }
    return prisma.workOrder.update({
        where: { id },
        data: {
            ...(data.complaint !== undefined && { complaint: data.complaint }),
            ...(data.diagnosticNotes !== undefined && { diagnosticNotes: data.diagnosticNotes }),
            ...(data.mechanicId !== undefined && { mechanicId: data.mechanicId }),
            ...(data.advisorId !== undefined && { advisorId: data.advisorId }),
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
const TERMINAL_STATES = ['Closed', 'Cancelled', 'Paid'];
async function addLineItem(prisma, workOrderId, actorId, data) {
    // Verify work order exists before entering the transaction.
    const existing = await prisma.workOrder.findUnique({ where: { id: workOrderId } });
    if (!existing) {
        throw (0, httpError_1.httpError)(`Work order '${workOrderId}' not found`, 404);
    }
    if (TERMINAL_STATES.includes(existing.status)) {
        throw (0, httpError_1.httpError)(`Cannot modify line items on a ${existing.status} work order`, 409);
    }
    const oldTotal = existing.totalAmount;
    return prisma.$transaction(async (tx) => {
        const subtotal = data.quantity * data.unitPrice;
        await tx.lineItem.create({
            data: {
                workOrderId,
                type: data.type,
                serviceId: data.serviceId ?? null,
                partId: data.partId ?? null,
                performerId: data.performerId ?? null,
                quantity: data.quantity,
                unitPrice: data.unitPrice,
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
            data: { totalAmount: newTotal },
            include: { lineItems: true, payments: true },
        });
        await (0, AuditLogService_1.createEntry)(tx, {
            workOrderId,
            actorId,
            action: 'AMOUNT_CHANGE',
            fromValue: String(oldTotal),
            toValue: String(newTotal),
        });
        return updated;
    });
}
/**
 * Updates `quantity` and/or `unitPrice` of an existing LineItem,
 * recalculates totalAmount, and writes an AMOUNT_CHANGE AuditLog entry —
 * all inside a single transaction.
 */
async function updateLineItem(prisma, workOrderId, lineItemId, actorId, data) {
    // Verify work order exists
    const workOrder = await prisma.workOrder.findUnique({ where: { id: workOrderId } });
    if (!workOrder) {
        throw (0, httpError_1.httpError)(`Work order '${workOrderId}' not found`, 404);
    }
    if (TERMINAL_STATES.includes(workOrder.status)) {
        throw (0, httpError_1.httpError)(`Cannot modify line items on a ${workOrder.status} work order`, 409);
    }
    // Verify line item exists and belongs to this work order
    const lineItem = await prisma.lineItem.findUnique({ where: { id: lineItemId } });
    if (!lineItem || lineItem.workOrderId !== workOrderId) {
        throw (0, httpError_1.httpError)(`Line item '${lineItemId}' not found`, 404);
    }
    const oldTotal = workOrder.totalAmount;
    return prisma.$transaction(async (tx) => {
        const newQuantity = data.quantity ?? lineItem.quantity;
        const newUnitPrice = data.unitPrice ?? lineItem.unitPrice;
        const newSubtotal = newQuantity * newUnitPrice;
        await tx.lineItem.update({
            where: { id: lineItemId },
            data: {
                ...(data.quantity !== undefined && { quantity: data.quantity }),
                ...(data.unitPrice !== undefined && { unitPrice: data.unitPrice }),
                subtotal: newSubtotal,
            },
        });
        // Recalculate totalAmount
        const agg = await tx.lineItem.aggregate({
            where: { workOrderId },
            _sum: { subtotal: true },
        });
        const newTotal = agg._sum.subtotal ?? 0;
        const updated = await tx.workOrder.update({
            where: { id: workOrderId },
            data: { totalAmount: newTotal },
            include: { lineItems: true, payments: true },
        });
        await (0, AuditLogService_1.createEntry)(tx, {
            workOrderId,
            actorId,
            action: 'AMOUNT_CHANGE',
            fromValue: String(oldTotal),
            toValue: String(newTotal),
        });
        return updated;
    });
}
// ---------------------------------------------------------------------------
// Status transition — delegates to WorkOrderStateMachine
// ---------------------------------------------------------------------------
/**
 * Maps a WorkOrderStateMachine rejection reason string to an HTTP status code.
 *
 * Rules (applied in order):
 *   - reason contains "ADMIN"              → 403 (role / permission error)
 *   - reason contains "cancelReason"       → 400 (missing cancel reason)
 *   - reason contains "reason is required" → 400 (missing rollback reason)
 *   - otherwise                            → 409 (guard failure, terminal, skip)
 */
function mapErrorToStatusCode(reason) {
    if (reason.includes('ADMIN'))
        return 403;
    if (reason.includes('cancelReason') || reason.includes('reason is required'))
        return 400;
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
async function transitionStatus(prisma, workOrderId, actorId, actorRole, targetStatus, opts) {
    const workOrder = await prisma.workOrder.findUnique({
        where: { id: workOrderId },
        include: { lineItems: true, payments: true },
    });
    if (!workOrder) {
        throw (0, httpError_1.httpError)(`Work order '${workOrderId}' not found`, 404);
    }
    // Closed is a terminal state — no transitions allowed from it
    if (workOrder.status === 'Closed') {
        throw (0, httpError_1.httpError)("Work order is in terminal state 'Closed' and cannot be transitioned", 409);
    }
    const rollback = WorkOrderStateMachine.isRollbackTransition(workOrder.status, targetStatus);
    const auditAction = rollback ? 'ROLLBACK' : 'STATUS_CHANGE';
    let result;
    if (rollback) {
        result = WorkOrderStateMachine.rollback(workOrder.status, targetStatus, actorRole, opts.reason ?? '');
    }
    else {
        result = WorkOrderStateMachine.transition(workOrder.status, targetStatus, actorRole, {
            cancelReason: opts.cancelReason,
            totalAmount: workOrder.totalAmount,
            paidAmount: workOrder.paidAmount,
        });
    }
    if (!result.ok) {
        const reason = result.reason;
        throw (0, httpError_1.httpError)(reason, mapErrorToStatusCode(reason));
    }
    // Persist status change and write audit log inside a single transaction
    return prisma.$transaction(async (tx) => {
        const updated = await tx.workOrder.update({
            where: { id: workOrderId },
            data: {
                status: targetStatus,
                ...(targetStatus === 'Cancelled' && opts.cancelReason !== undefined
                    ? { cancelReason: opts.cancelReason }
                    : {}),
            },
            include: { lineItems: true, payments: true },
        });
        await (0, AuditLogService_1.createEntry)(tx, {
            workOrderId,
            actorId,
            action: auditAction,
            fromValue: workOrder.status,
            toValue: targetStatus,
            ...(auditAction === 'ROLLBACK' ? { reason: opts.reason } : {}),
        });
        return updated;
    });
}
/**
 * Removes a LineItem, recalculates totalAmount, and writes an AMOUNT_CHANGE
 * AuditLog entry — all inside a single transaction.
 */
async function removeLineItem(prisma, workOrderId, lineItemId, actorId) {
    // Verify work order exists
    const workOrder = await prisma.workOrder.findUnique({ where: { id: workOrderId } });
    if (!workOrder) {
        throw (0, httpError_1.httpError)(`Work order '${workOrderId}' not found`, 404);
    }
    if (TERMINAL_STATES.includes(workOrder.status)) {
        throw (0, httpError_1.httpError)(`Cannot modify line items on a ${workOrder.status} work order`, 409);
    }
    // Verify line item exists and belongs to this work order
    const lineItem = await prisma.lineItem.findUnique({ where: { id: lineItemId } });
    if (!lineItem || lineItem.workOrderId !== workOrderId) {
        throw (0, httpError_1.httpError)(`Line item '${lineItemId}' not found`, 404);
    }
    const oldTotal = workOrder.totalAmount;
    return prisma.$transaction(async (tx) => {
        await tx.lineItem.delete({ where: { id: lineItemId } });
        // Recalculate totalAmount (may be zero if last item was removed)
        const agg = await tx.lineItem.aggregate({
            where: { workOrderId },
            _sum: { subtotal: true },
        });
        const newTotal = agg._sum.subtotal ?? 0;
        const updated = await tx.workOrder.update({
            where: { id: workOrderId },
            data: { totalAmount: newTotal },
            include: { lineItems: true, payments: true },
        });
        await (0, AuditLogService_1.createEntry)(tx, {
            workOrderId,
            actorId,
            action: 'AMOUNT_CHANGE',
            fromValue: String(oldTotal),
            toValue: String(newTotal),
        });
        return updated;
    });
}
