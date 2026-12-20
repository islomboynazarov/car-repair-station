import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { LineItemType } from '@prisma/client';
import { prisma } from '../prisma';
import { verifyToken, requireRole } from '../middleware/auth';
import { TotalCalculator } from '../services/TotalCalculator';

// mergeParams: true allows this router to access params from parent router
// (the workOrderId stored as :id in the parent /:id/line-items mount)
const router = Router({ mergeParams: true });

const IMMUTABLE_STATUSES = ['PAID', 'CLOSED', 'CANCELLED'];

// All routes require authentication
router.use(verifyToken);

const createLineItemSchema = z.object({
  type: z.nativeEnum(LineItemType),
  serviceId: z.string().optional(),
  partId: z.string().optional(),
  performerId: z.string().optional(),
  quantity: z.number().int().positive(),
  unitPrice: z.number().nonnegative(),
});

const updateLineItemSchema = z.object({
  quantity: z.number().int().positive().optional(),
  unitPrice: z.number().nonnegative().optional(),
});

// POST / — create line item (mounted at /:id/line-items in workOrders router)
router.post(
  '/',
  requireRole('ADMIN', 'ADVISOR', 'MECHANIC'),
  async (req: Request, res: Response): Promise<void> => {
    const parsed = createLineItemSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Validation error', details: parsed.error.errors });
      return;
    }

    try {
      const workOrderId = req.params['id'] as string;
      const actor = req.user!;

      // Check work order exists
      const workOrder = await prisma.workOrder.findUnique({ where: { id: workOrderId } });
      if (!workOrder) {
        res.status(404).json({ error: 'Work order not found' });
        return;
      }

      // Mechanic restriction: can only modify work orders assigned to them
      if (actor.role === 'MECHANIC' && workOrder.mechanicId !== actor.sub) {
        res.status(403).json({ error: 'Not assigned to this work order' });
        return;
      }

      // Immutable status guard: cannot modify line items on PAID, CLOSED, or CANCELLED work orders
      if (IMMUTABLE_STATUSES.includes(workOrder.status)) {
        res.status(409).json({ error: 'Cannot modify line items on a work order with status ' + workOrder.status });
        return;
      }

      const { type, serviceId, partId, performerId, quantity, unitPrice } = parsed.data;

      // Validate foreign key references
      if (serviceId) {
        const service = await prisma.service.findUnique({ where: { id: serviceId } });
        if (!service) { res.status(404).json({ error: 'Service not found' }); return; }
      }
      if (partId) {
        const part = await prisma.part.findUnique({ where: { id: partId } });
        if (!part) { res.status(404).json({ error: 'Part not found' }); return; }
      }
      if (performerId) {
        const performer = await prisma.employee.findUnique({ where: { id: performerId } });
        if (!performer) { res.status(404).json({ error: 'Performer not found' }); return; }
      }
      const subtotal = quantity * unitPrice;

      const lineItem = await prisma.$transaction(async (tx) => {
        const item = await tx.lineItem.create({
          data: {
            workOrderId,
            type,
            serviceId,
            partId,
            performerId,
            quantity,
            unitPrice,
            subtotal,
          },
        });
        await TotalCalculator.recalculate(tx, workOrderId, actor.sub);
        return item;
      });

      res.status(201).json(lineItem);
    } catch (_err) {
      res.status(500).json({ error: 'Internal server error' });
    }
  }
);

// PATCH /:itemId — update quantity/unitPrice, recompute subtotal
router.patch(
  '/:itemId',
  requireRole('ADMIN', 'ADVISOR', 'MECHANIC'),
  async (req: Request, res: Response): Promise<void> => {
    const parsed = updateLineItemSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Validation error', details: parsed.error.errors });
      return;
    }

    try {
      const workOrderId = req.params['id'] as string;
      const itemId = req.params['itemId'] as string;
      const actor = req.user!;

      // Check work order exists
      const workOrder = await prisma.workOrder.findUnique({ where: { id: workOrderId } });
      if (!workOrder) {
        res.status(404).json({ error: 'Work order not found' });
        return;
      }

      // Mechanic restriction
      if (actor.role === 'MECHANIC' && workOrder.mechanicId !== actor.sub) {
        res.status(403).json({ error: 'Not assigned to this work order' });
        return;
      }

      // Immutable status guard
      if (IMMUTABLE_STATUSES.includes(workOrder.status)) {
        res.status(409).json({ error: 'Cannot modify line items on a work order with status ' + workOrder.status });
        return;
      }

      // Check line item exists and belongs to this work order
      const existing = await prisma.lineItem.findUnique({ where: { id: itemId } });
      if (!existing || existing.workOrderId !== workOrderId) {
        res.status(404).json({ error: 'Line item not found' });
        return;
      }

      const quantity = parsed.data.quantity ?? existing.quantity;
      const unitPrice = parsed.data.unitPrice ?? existing.unitPrice;
      const subtotal = quantity * unitPrice;

      const lineItem = await prisma.$transaction(async (tx) => {
        const item = await tx.lineItem.update({
          where: { id: itemId },
          data: { quantity, unitPrice, subtotal },
        });
        await TotalCalculator.recalculate(tx, workOrderId, actor.sub);
        return item;
      });

      res.json(lineItem);
    } catch (_err) {
      res.status(500).json({ error: 'Internal server error' });
    }
  }
);

// DELETE /:itemId — delete line item, recalculate total
router.delete(
  '/:itemId',
  requireRole('ADMIN', 'ADVISOR', 'MECHANIC'),
  async (req: Request, res: Response): Promise<void> => {
    try {
      const workOrderId = req.params['id'] as string;
      const itemId = req.params['itemId'] as string;
      const actor = req.user!;

      // Check work order exists
      const workOrder = await prisma.workOrder.findUnique({ where: { id: workOrderId } });
      if (!workOrder) {
        res.status(404).json({ error: 'Work order not found' });
        return;
      }

      // Mechanic restriction
      if (actor.role === 'MECHANIC' && workOrder.mechanicId !== actor.sub) {
        res.status(403).json({ error: 'Not assigned to this work order' });
        return;
      }

      // Immutable status guard
      if (IMMUTABLE_STATUSES.includes(workOrder.status)) {
        res.status(409).json({ error: 'Cannot modify line items on a work order with status ' + workOrder.status });
        return;
      }

      // Check line item exists and belongs to this work order
      const existing = await prisma.lineItem.findUnique({ where: { id: itemId } });
      if (!existing || existing.workOrderId !== workOrderId) {
        res.status(404).json({ error: 'Line item not found' });
        return;
      }

      await prisma.$transaction(async (tx) => {
        await tx.lineItem.delete({ where: { id: itemId } });
        await TotalCalculator.recalculate(tx, workOrderId, actor.sub);
      });

      res.json({ message: 'Deleted' });
    } catch (_err) {
      res.status(500).json({ error: 'Internal server error' });
    }
  }
);

export default router;
