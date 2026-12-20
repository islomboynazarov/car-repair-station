import { Prisma } from '@prisma/client';
import { AuditLogService } from './AuditLogService';

export class TotalCalculator {
  /**
   * Recomputes WorkOrder.totalAmount from the sum of all LineItem.subtotal values.
   * If the total changed, updates the work order AND writes an AMOUNT_CHANGE AuditLog
   * entry — both inside the same transaction provided by the caller.
   */
  static async recalculate(
    tx: Prisma.TransactionClient,
    workOrderId: string,
    actorId: string
  ): Promise<void> {
    // 1. Sum all line item subtotals for this work order
    const result = await tx.lineItem.aggregate({
      _sum: { subtotal: true },
      where: { workOrderId },
    });
    const newTotal = result._sum.subtotal ?? 0;

    // 2. Read current totalAmount
    const wo = await tx.workOrder.findUniqueOrThrow({
      where: { id: workOrderId },
      select: { totalAmount: true },
    });

    // 3. Only write if the total actually changed
    if (newTotal !== wo.totalAmount) {
      await tx.workOrder.update({
        where: { id: workOrderId },
        data: { totalAmount: newTotal },
      });
      await AuditLogService.record(
        tx,
        workOrderId,
        actorId,
        'AMOUNT_CHANGE',
        String(wo.totalAmount),
        String(newTotal)
      );
    }
  }
}
