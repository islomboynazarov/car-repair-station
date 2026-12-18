import { Request, Response, NextFunction, RequestHandler } from 'express';
import { PrismaClient } from '@prisma/client';

/**
 * Factory that returns Express middleware ensuring a MECHANIC user can only
 * modify work orders that are assigned to them (WorkOrder.mechanicId === req.user.id).
 *
 * Non-MECHANIC roles bypass this check entirely (i.e., ADMIN and ADVISOR pass through).
 * Must be used after `authenticate` middleware.
 *
 * Reads the work order ID from `req.params.id`.
 *
 * Usage:
 *   router.patch('/:id', authenticate, requireAssignedMechanic(prisma), handler);
 */
export function requireAssignedMechanic(prisma: PrismaClient): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    // Only enforce for MECHANIC role; other roles pass through
    if (!req.user || req.user.role !== 'MECHANIC') {
      next();
      return;
    }

    const rawId = req.params['id'];
    const workOrderId = Array.isArray(rawId) ? rawId[0] : rawId;
    if (!workOrderId) {
      res.status(400).json({ error: 'Work order ID is required' });
      return;
    }

    const workOrder = await prisma.workOrder.findUnique({
      where: { id: workOrderId },
      select: { mechanicId: true },
    });

    if (!workOrder) {
      res.status(404).json({ error: 'Work order not found' });
      return;
    }

    if (workOrder.mechanicId !== req.user.id) {
      res.status(403).json({ error: 'Forbidden: not assigned to this work order' });
      return;
    }

    next();
  };
}
