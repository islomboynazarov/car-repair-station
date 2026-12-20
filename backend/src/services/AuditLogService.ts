import { Prisma } from '@prisma/client';

export class AuditLogService {
  static async record(
    tx: Prisma.TransactionClient,
    workOrderId: string,
    actorId: string,
    action: string,
    fromValue?: string,
    toValue?: string,
    reason?: string
  ): Promise<void> {
    await tx.auditLog.create({
      data: { workOrderId, actorId, action, fromValue, toValue, reason },
    });
  }
}
