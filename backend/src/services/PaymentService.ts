/**
 * PaymentService — records and lists payments against a WorkOrder.
 *
 * Key invariants:
 *   - Every call to recordPayment increments WorkOrder.paidAmount atomically
 *     inside a single Prisma transaction.
 *   - An AMOUNT_CHANGE AuditLog row is written on every payment recorded.
 *   - Payments cannot be recorded on Closed or Cancelled work orders.
 */

import { PrismaClient, Payment } from '@prisma/client';
import { createEntry } from './AuditLogService';

// ---------------------------------------------------------------------------
// Helper: throw typed HTTP errors
// ---------------------------------------------------------------------------

function httpError(message: string, statusCode: number): Error {
  const err = new Error(message) as Error & { statusCode: number };
  err.statusCode = statusCode;
  return err;
}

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
export async function recordPayment(
  prisma: PrismaClient,
  workOrderId: string,
  actorId: string,
  data: { amount: number; method: string },
): Promise<Payment> {
  // Early validation before entering the transaction
  if (typeof data.amount !== 'number' || isNaN(data.amount) || data.amount <= 0) {
    throw httpError('amount must be a positive number', 400);
  }

  return prisma.$transaction(async (tx) => {
    // 1. Fetch the work order
    const workOrder = await tx.workOrder.findUnique({ where: { id: workOrderId } });
    if (!workOrder) {
      throw httpError(`Work order '${workOrderId}' not found`, 404);
    }

    // 2. Guard: cannot pay a closed or cancelled work order
    if (workOrder.status === 'Closed' || workOrder.status === 'Cancelled') {
      throw httpError(
        `Cannot record payment on a ${workOrder.status} work order`,
        409,
      );
    }

    // 3. Validate amount > 0 (defensive — also checked before transaction)
    if (data.amount <= 0) {
      throw httpError('amount must be a positive number', 400);
    }

    // 4. Create the Payment row
    const payment = await tx.payment.create({
      data: {
        workOrderId,
        amount:  data.amount,
        paidAt:  new Date(),
        method:  data.method,
      },
    });

    // 5. Compute new paidAmount
    const oldPaidAmount = workOrder.paidAmount;
    const newPaidAmount = oldPaidAmount + data.amount;

    // 6. Update WorkOrder.paidAmount
    await tx.workOrder.update({
      where: { id: workOrderId },
      data:  { paidAmount: newPaidAmount },
    });

    // 7. Write AMOUNT_CHANGE AuditLog entry
    await createEntry(tx as unknown as PrismaClient, {
      workOrderId,
      actorId,
      action:    'AMOUNT_CHANGE',
      fromValue: String(oldPaidAmount),
      toValue:   String(newPaidAmount),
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
export async function listPayments(
  prisma: PrismaClient,
  workOrderId: string,
): Promise<Payment[]> {
  return prisma.payment.findMany({
    where:   { workOrderId },
    orderBy: { paidAt: 'asc' },
  });
}
