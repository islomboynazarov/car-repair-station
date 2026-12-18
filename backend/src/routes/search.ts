/**
 * Global search router — INC-11.
 *
 * GET /api/search?q=<query>
 *   Searches customers (by fullName or phone) and vehicles (by vin or licensePlate)
 *   in parallel. Both result sets exclude soft-deleted records.
 *   Returns 400 if q is missing or empty.
 *   Requires authentication (any role).
 *
 * Note: SQLite LIKE is case-insensitive for ASCII by default.
 *       `mode: 'insensitive'` is PostgreSQL-only and must NOT be used here.
 */

import { Router } from 'express';
import { PrismaClient } from '@prisma/client';
import { CustomerService } from '../services/CustomerService';
import { VehicleService } from '../services/VehicleService';

export function createSearchRouter(prisma: PrismaClient): Router {
  const router = Router();

  /**
   * GET /api/search?q=<query>
   * Response shape: { customers: Customer[], vehicles: Vehicle[] }
   */
  router.get('/', async (req, res): Promise<void> => {
    const q = req.query.q;

    if (typeof q !== 'string' || q.trim() === '') {
      res.status(400).json({
        error:   'Missing search query',
        details: 'q parameter is required and must be a non-empty string',
      });
      return;
    }

    try {
      const [customers, vehicles] = await Promise.all([
        CustomerService.search(prisma, q.trim()),
        VehicleService.search(prisma, q.trim()),
      ]);

      res.json({ customers, vehicles });
    } catch (err) {
      const error = err as Error & { statusCode?: number };
      res.status(error.statusCode ?? 500).json({ error: error.message });
    }
  });

  return router;
}
