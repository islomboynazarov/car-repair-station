"use strict";
/**
 * AuditLogService — persists AuditLog rows to the database.
 *
 * Design note: This module is intentionally separate from WorkOrderStateMachine,
 * which remains a pure TypeScript module with no database I/O. The correct
 * calling pattern is:
 *
 *   const result = transition(from, to, role, opts);
 *   if (result.ok) {
 *     // persist the new status to the database, then:
 *     await createEntry(prisma, { action: 'STATUS_CHANGE', ... });
 *   }
 *
 * Both the main PrismaClient instance and a transaction client (Prisma.TransactionClient)
 * satisfy the structural type used here, so callers inside a transaction can pass `tx`
 * directly without casting.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.createEntry = createEntry;
/**
 * Persists a single AuditLog row.
 *
 * @param prisma  A PrismaClient instance or a transaction client (`tx`) from
 *                `prisma.$transaction(async (tx) => { ... })`.
 * @param params  The fields to record.
 */
async function createEntry(prisma, params) {
    await prisma.auditLog.create({
        data: {
            workOrderId: params.workOrderId,
            actorId: params.actorId,
            action: params.action,
            fromValue: params.fromValue ?? null,
            toValue: params.toValue ?? null,
            reason: params.reason ?? null,
        },
    });
}
