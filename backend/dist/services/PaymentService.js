"use strict";
/**
 * PaymentService — records and lists payments against a WorkOrder.
 *
 * Key invariants:
 *   - Every call to recordPayment increments WorkOrder.paidAmount atomically
 *     inside a single Prisma transaction.
 *   - An AMOUNT_CHANGE AuditLog row is written on every payment recorded.
 *   - Payments cannot be recorded on Closed or Cancelled work orders.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.recordPayment = recordPayment;
exports.listPayments = listPayments;
const AuditLogService_1 = require("./AuditLogService");
const httpError_1 = require("../utils/httpError");
// ---------------------------------------------------------------------------
// recordPayment
// ---------------------------------------------------------------------------
/**
 * Records a payment against a WorkOrder.
 *
 * All operations are performed inside a single Prisma transaction:
 *   1. Fetch the work order (throws 404 if not found).
 *   2. Guard: status is not Closed or Cancelled (throws 409).
 *   3. Validate amount > 0 (throws 400).
 *   4. Create the Payment row.
 *   5. Compute newPaidAmount = workOrder.paidAmount + amount.
 *   6. Update WorkOrder.paidAmount.
 *   7. Write an AMOUNT_CHANGE AuditLog entry.
 *   8. Return the created Payment.
 */
async function recordPayment(prisma, workOrderId, actorId, data) {
    // Early validation before entering the transaction
    if (typeof data.amount !== 'number' || isNaN(data.amount) || data.amount <= 0) {
        throw (0, httpError_1.httpError)('amount must be a positive number', 400);
    }
    return prisma.$transaction(async (tx) => {
        // 1. Fetch the work order
        const workOrder = await tx.workOrder.findUnique({ where: { id: workOrderId } });
        if (!workOrder) {
            throw (0, httpError_1.httpError)(`Work order '${workOrderId}' not found`, 404);
        }
        // 2. Guard: cannot pay a closed or cancelled work order
        if (workOrder.status === 'Closed' || workOrder.status === 'Cancelled') {
            throw (0, httpError_1.httpError)(`Cannot record payment on a ${workOrder.status} work order`, 409);
        }
        // 3. Validate amount > 0 (defensive — also checked before transaction)
        if (data.amount <= 0) {
            throw (0, httpError_1.httpError)('amount must be a positive number', 400);
        }
        // Guard: overpayment check
        const remaining = workOrder.totalAmount - workOrder.paidAmount;
        if (data.amount > remaining) {
            throw (0, httpError_1.httpError)(`Payment amount (${data.amount}) exceeds remaining balance (${remaining})`, 400);
        }
        // 4. Create the Payment row
        const payment = await tx.payment.create({
            data: {
                workOrderId,
                amount: data.amount,
                paidAt: new Date(),
                method: data.method,
            },
        });
        // 5. Compute new paidAmount
        const oldPaidAmount = workOrder.paidAmount;
        const newPaidAmount = oldPaidAmount + data.amount;
        // 6. Update WorkOrder.paidAmount
        await tx.workOrder.update({
            where: { id: workOrderId },
            data: { paidAmount: newPaidAmount },
        });
        // 7. Write AMOUNT_CHANGE AuditLog entry
        await (0, AuditLogService_1.createEntry)(tx, {
            workOrderId,
            actorId,
            action: 'AMOUNT_CHANGE',
            fromValue: String(oldPaidAmount),
            toValue: String(newPaidAmount),
        });
        // 8. Return the created Payment
        return payment;
    });
}
// ---------------------------------------------------------------------------
// listPayments
// ---------------------------------------------------------------------------
/**
 * Returns all Payment records for the given work order, ordered by paidAt ascending.
 */
async function listPayments(prisma, workOrderId) {
    return prisma.payment.findMany({
        where: { workOrderId },
        orderBy: { paidAt: 'asc' },
    });
}
