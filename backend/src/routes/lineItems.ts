/**
 * Line Item routes — INC-08.
 *
 * Mounted at /api/work-orders so the router handles:
 *   POST   /:id/line-items
 *   PATCH  /:id/line-items/:liId
 *   DELETE /:id/line-items/:liId
 *
 * RBAC:
 *   Any authenticated role may call these endpoints.
 *   MECHANICs can only mutate line items on work orders assigned to them
 *   (enforced by requireAssignedMechanic middleware).
 */

import { Router } from 'express';
import { PrismaClient, LineItemType } from '@prisma/client';
import { requireAssignedMechanic } from '../middleware/requireAssignedMechanic';
import {
  addLineItem,
  updateLineItem,
  removeLineItem,
} from '../services/WorkOrderService';

const VALID_TYPES = new Set<string>(['SERVICE', 'PART']);

export function createLineItemRouter(prisma: PrismaClient): Router {
  // mergeParams: true lets this router see `:id` defined in the parent scope
  const router = Router({ mergeParams: true });

  // -------------------------------------------------------------------------
  // POST /:id/line-items
  // Adds a line item, recalculates totalAmount, writes AMOUNT_CHANGE audit log.
  // -------------------------------------------------------------------------
  router.post(
    '/:id/line-items',
    requireAssignedMechanic(prisma),
    async (req, res): Promise<void> => {
      const workOrderId = req.params['id'] as string;
      const actorId = req.user!.id;

      const { type, serviceId, partId, performerId, quantity, unitPrice } = req.body as {
        type?:        unknown;
        serviceId?:   unknown;
        partId?:      unknown;
        performerId?: unknown;
        quantity?:    unknown;
        unitPrice?:   unknown;
      };

      // Validate type
      if (typeof type !== 'string' || !VALID_TYPES.has(type)) {
        res.status(400).json({ error: 'type is required', details: 'type must be SERVICE or PART' });
        return;
      }

      // Validate quantity
      if (typeof quantity !== 'number' || isNaN(quantity) || quantity <= 0) {
        res.status(400).json({ error: 'quantity is required', details: 'quantity must be a positive number' });
        return;
      }

      // Validate unitPrice
      if (typeof unitPrice !== 'number' || isNaN(unitPrice) || unitPrice < 0) {
        res.status(400).json({ error: 'unitPrice is required', details: 'unitPrice must be a non-negative number' });
        return;
      }

      // Type-specific validation
      if (type === 'SERVICE' && serviceId !== undefined && serviceId !== null && typeof serviceId !== 'string') {
        res.status(400).json({ error: 'Invalid field', details: 'serviceId must be a string' });
        return;
      }
      if (type === 'PART' && partId !== undefined && partId !== null && typeof partId !== 'string') {
        res.status(400).json({ error: 'Invalid field', details: 'partId must be a string' });
        return;
      }
      if (performerId !== undefined && performerId !== null && typeof performerId !== 'string') {
        res.status(400).json({ error: 'Invalid field', details: 'performerId must be a string' });
        return;
      }

      try {
        const updated = await addLineItem(prisma, workOrderId, actorId, {
          type:        type as LineItemType,
          serviceId:   typeof serviceId   === 'string' ? serviceId   : undefined,
          partId:      typeof partId      === 'string' ? partId      : undefined,
          performerId: typeof performerId === 'string' ? performerId : undefined,
          quantity:    quantity as number,
          unitPrice:   unitPrice as number,
        });
        res.status(201).json(updated);
      } catch (err) {
        const error = err as Error & { statusCode?: number };
        res.status(error.statusCode ?? 500).json({ error: error.message });
      }
    },
  );

  // -------------------------------------------------------------------------
  // PATCH /:id/line-items/:liId
  // Updates quantity/unitPrice, recalculates totalAmount, writes audit log.
  // -------------------------------------------------------------------------
  router.patch(
    '/:id/line-items/:liId',
    requireAssignedMechanic(prisma),
    async (req, res): Promise<void> => {
      const workOrderId = req.params['id'] as string;
      const lineItemId  = req.params['liId'] as string;
      const actorId     = req.user!.id;

      const { quantity, unitPrice } = req.body as {
        quantity?:  unknown;
        unitPrice?: unknown;
      };

      if (quantity === undefined && unitPrice === undefined) {
        res.status(400).json({ error: 'No fields to update', details: 'Provide at least one of: quantity, unitPrice' });
        return;
      }

      if (quantity !== undefined && (typeof quantity !== 'number' || isNaN(quantity) || quantity <= 0)) {
        res.status(400).json({ error: 'Invalid field', details: 'quantity must be a positive number' });
        return;
      }
      if (unitPrice !== undefined && (typeof unitPrice !== 'number' || isNaN(unitPrice) || unitPrice < 0)) {
        res.status(400).json({ error: 'Invalid field', details: 'unitPrice must be a non-negative number' });
        return;
      }

      try {
        const updated = await updateLineItem(prisma, workOrderId, lineItemId, actorId, {
          ...(quantity  !== undefined && { quantity:  quantity  as number }),
          ...(unitPrice !== undefined && { unitPrice: unitPrice as number }),
        });
        res.json(updated);
      } catch (err) {
        const error = err as Error & { statusCode?: number };
        res.status(error.statusCode ?? 500).json({ error: error.message });
      }
    },
  );

  // -------------------------------------------------------------------------
  // DELETE /:id/line-items/:liId
  // Removes a line item, recalculates totalAmount, writes audit log.
  // -------------------------------------------------------------------------
  router.delete(
    '/:id/line-items/:liId',
    requireAssignedMechanic(prisma),
    async (req, res): Promise<void> => {
      const workOrderId = req.params['id'] as string;
      const lineItemId  = req.params['liId'] as string;
      const actorId     = req.user!.id;

      try {
        const updated = await removeLineItem(prisma, workOrderId, lineItemId, actorId);
        res.json(updated);
      } catch (err) {
        const error = err as Error & { statusCode?: number };
        res.status(error.statusCode ?? 500).json({ error: error.message });
      }
    },
  );

  return router;
}
