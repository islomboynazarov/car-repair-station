import { Router } from 'express';
import { PrismaClient } from '@prisma/client';
import { requireRole } from '../middleware/requireRole';
import {
  createPart,
  listParts,
  updatePart,
  deletePart,
} from '../services/CatalogService';

type AppError = Error & { statusCode?: number };

/**
 * Creates and returns the parts router.
 *
 * Routes:
 *   GET    /             — list all parts (any authenticated role)
 *   POST   /             — create part (ADMIN or ADVISOR)
 *   PATCH  /:id          — update part (ADMIN or ADVISOR)
 *   DELETE /:id          — hard-delete part (ADMIN or ADVISOR)
 */
export function createPartRouter(prisma: PrismaClient): Router {
  const router = Router();

  // GET /api/parts — accessible to all authenticated roles
  router.get('/', async (_req, res): Promise<void> => {
    try {
      const parts = await listParts(prisma);
      res.json(parts);
    } catch {
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // POST /api/parts — ADMIN or ADVISOR only
  router.post('/', requireRole('ADMIN', 'ADVISOR'), async (req, res): Promise<void> => {
    const { sku, name, purchasePrice, salePrice } = req.body as {
      sku?: unknown;
      name?: unknown;
      purchasePrice?: unknown;
      salePrice?: unknown;
    };

    if (typeof sku !== 'string' || sku.trim() === '') {
      res.status(400).json({ error: 'sku is required', details: 'sku must be a non-empty string' });
      return;
    }
    if (typeof name !== 'string' || name.trim() === '') {
      res.status(400).json({ error: 'name is required', details: 'name must be a non-empty string' });
      return;
    }
    if (typeof purchasePrice !== 'number' || isNaN(purchasePrice) || purchasePrice < 0) {
      res.status(400).json({ error: 'purchasePrice is required', details: 'purchasePrice must be a non-negative number' });
      return;
    }
    if (typeof salePrice !== 'number' || isNaN(salePrice) || salePrice < 0) {
      res.status(400).json({ error: 'salePrice is required', details: 'salePrice must be a non-negative number' });
      return;
    }

    try {
      const part = await createPart(prisma, {
        sku: sku.trim(),
        name: name.trim(),
        purchasePrice,
        salePrice,
      });
      res.status(201).json(part);
    } catch (err) {
      const error = err as AppError;
      if (error.statusCode === 409) {
        res.status(409).json({ error: error.message });
        return;
      }
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // PATCH /api/parts/:id — ADMIN or ADVISOR only
  router.patch('/:id', requireRole('ADMIN', 'ADVISOR'), async (req, res): Promise<void> => {
    const id = req.params['id'] as string;
    const { sku, name, purchasePrice, salePrice } = req.body as {
      sku?: unknown;
      name?: unknown;
      purchasePrice?: unknown;
      salePrice?: unknown;
    };

    const updateData: { sku?: string; name?: string; purchasePrice?: number; salePrice?: number } = {};

    if (sku !== undefined) {
      if (typeof sku !== 'string' || sku.trim() === '') {
        res.status(400).json({ error: 'sku must be a non-empty string' });
        return;
      }
      updateData.sku = sku.trim();
    }

    if (name !== undefined) {
      if (typeof name !== 'string' || name.trim() === '') {
        res.status(400).json({ error: 'name must be a non-empty string' });
        return;
      }
      updateData.name = name.trim();
    }

    if (purchasePrice !== undefined) {
      if (typeof purchasePrice !== 'number' || isNaN(purchasePrice) || purchasePrice < 0) {
        res.status(400).json({ error: 'purchasePrice must be a non-negative number' });
        return;
      }
      updateData.purchasePrice = purchasePrice;
    }

    if (salePrice !== undefined) {
      if (typeof salePrice !== 'number' || isNaN(salePrice) || salePrice < 0) {
        res.status(400).json({ error: 'salePrice must be a non-negative number' });
        return;
      }
      updateData.salePrice = salePrice;
    }

    try {
      const part = await updatePart(prisma, id, updateData);
      res.json(part);
    } catch (err) {
      const error = err as AppError;
      if (error.statusCode === 404) {
        res.status(404).json({ error: error.message });
        return;
      }
      if (error.statusCode === 409) {
        res.status(409).json({ error: error.message });
        return;
      }
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // DELETE /api/parts/:id — ADMIN or ADVISOR only (hard-delete)
  router.delete('/:id', requireRole('ADMIN', 'ADVISOR'), async (req, res): Promise<void> => {
    const id = req.params['id'] as string;

    try {
      await deletePart(prisma, id);
      res.json({ message: 'Part deleted successfully' });
    } catch (err) {
      const error = err as AppError;
      if (error.statusCode === 404) {
        res.status(404).json({ error: error.message });
        return;
      }
      if (error.statusCode === 409) {
        res.status(409).json({ error: error.message });
        return;
      }
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  return router;
}
