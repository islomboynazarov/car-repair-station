/**
 * Payment routes — INC-10.
 *
 * Mounted at /api/work-orders/:id/payments so the router handles:
 *   POST  /  — record a payment (ADMIN, ADVISOR only)
 *   GET   /  — list payments for a work order (any authenticated role)
 *
 * Uses { mergeParams: true } so the `:id` from the parent mount path
 * (/api/work-orders/:id/payments) is accessible as req.params['id'].
 */

import { Router } from 'express';
import { PrismaClient } from '@prisma/client';
import { requireRole } from '../middleware/requireRole';
import { recordPayment, listPayments } from '../services/PaymentService';

export function createPaymentRouter(prisma: PrismaClient): Router {
  // mergeParams: true lets this router see `:id` defined in the parent mount path
  const router = Router({ mergeParams: true });

  // -------------------------------------------------------------------------
  // POST /
  // Record a payment; restricted to ADMIN and ADVISOR only.
  // -------------------------------------------------------------------------
  router.post(
    '/',
    requireRole('ADMIN', 'ADVISOR'),
    async (req, res): Promise<void> => {
      // req.params is typed as {} for a bare '/' route; id arrives via mergeParams
      const workOrderId = (req.params as Record<string, string>)['id'];
      const actorId     = req.user!.id;

      const { amount, method } = req.body as { amount?: unknown; method?: unknown };

      // Validate amount
      if (typeof amount !== 'number' || isNaN(amount as number) || (amount as number) <= 0) {
        res.status(400).json({
          error:   'amount must be a positive number',
          details: 'amount must be a number greater than 0',
        });
        return;
      }

      // Validate method
      if (typeof method !== 'string' || method.trim() === '') {
        res.status(400).json({
          error:   'method is required',
          details: 'method must be a non-empty string',
        });
        return;
      }

      try {
        const payment = await recordPayment(prisma, workOrderId, actorId, {
          amount: amount as number,
          method: method as string,
        });
        res.status(201).json(payment);
      } catch (err) {
        const error = err as Error & { statusCode?: number };
        res.status(error.statusCode ?? 500).json({ error: error.message });
      }
    },
  );

  // -------------------------------------------------------------------------
  // GET /
  // List all payments for the work order; any authenticated role.
  // -------------------------------------------------------------------------
  router.get(
    '/',
    async (req, res): Promise<void> => {
      // req.params is typed as {} for a bare '/' route; id arrives via mergeParams
      const workOrderId = (req.params as Record<string, string>)['id'];

      try {
        const payments = await listPayments(prisma, workOrderId);
        res.json(payments);
      } catch (err) {
        const error = err as Error & { statusCode?: number };
        res.status(error.statusCode ?? 500).json({ error: error.message });
      }
    },
  );

  return router;
}
