import { Router } from 'express';
import { PrismaClient } from '@prisma/client';
import { requireRole } from '../middleware/requireRole';
import {
  createService,
  listServices,
  updateService,
  deleteService,
} from '../services/CatalogService';

type AppError = Error & { statusCode?: number };

/**
 * Creates and returns the services router.
 *
 * Routes:
 *   GET    /             — list all services (any authenticated role)
 *   POST   /             — create service (ADMIN or ADVISOR)
 *   PATCH  /:id          — update service (ADMIN or ADVISOR)
 *   DELETE /:id          — hard-delete service (ADMIN or ADVISOR)
 */
export function createServiceRouter(prisma: PrismaClient): Router {
  const router = Router();

  // GET /api/services — accessible to all authenticated roles
  router.get('/', async (_req, res): Promise<void> => {
    try {
      const services = await listServices(prisma);
      res.json(services);
    } catch {
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // POST /api/services — ADMIN or ADVISOR only
  router.post('/', requireRole('ADMIN', 'ADVISOR'), async (req, res): Promise<void> => {
    const { code, name, standardHours, price } = req.body as {
      code?: unknown;
      name?: unknown;
      standardHours?: unknown;
      price?: unknown;
    };

    if (typeof code !== 'string' || code.trim() === '') {
      res.status(400).json({ error: 'code is required', details: 'code must be a non-empty string' });
      return;
    }
    if (typeof name !== 'string' || name.trim() === '') {
      res.status(400).json({ error: 'name is required', details: 'name must be a non-empty string' });
      return;
    }
    if (typeof standardHours !== 'number' || isNaN(standardHours) || standardHours < 0) {
      res.status(400).json({ error: 'standardHours is required', details: 'standardHours must be a non-negative number' });
      return;
    }
    if (typeof price !== 'number' || isNaN(price) || price < 0) {
      res.status(400).json({ error: 'price is required', details: 'price must be a non-negative number' });
      return;
    }

    try {
      const service = await createService(prisma, {
        code: code.trim(),
        name: name.trim(),
        standardHours,
        price,
      });
      res.status(201).json(service);
    } catch (err) {
      const error = err as AppError;
      if (error.statusCode === 409) {
        res.status(409).json({ error: error.message });
        return;
      }
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // PATCH /api/services/:id — ADMIN or ADVISOR only
  router.patch('/:id', requireRole('ADMIN', 'ADVISOR'), async (req, res): Promise<void> => {
    const id = req.params['id'] as string;
    const { name, price, standardHours } = req.body as {
      name?: unknown;
      price?: unknown;
      standardHours?: unknown;
    };

    const updateData: { name?: string; price?: number; standardHours?: number } = {};

    if (name !== undefined) {
      if (typeof name !== 'string' || name.trim() === '') {
        res.status(400).json({ error: 'name must be a non-empty string' });
        return;
      }
      updateData.name = name.trim();
    }

    if (price !== undefined) {
      if (typeof price !== 'number' || isNaN(price) || price < 0) {
        res.status(400).json({ error: 'price must be a non-negative number' });
        return;
      }
      updateData.price = price;
    }

    if (standardHours !== undefined) {
      if (typeof standardHours !== 'number' || isNaN(standardHours) || standardHours < 0) {
        res.status(400).json({ error: 'standardHours must be a non-negative number' });
        return;
      }
      updateData.standardHours = standardHours;
    }

    try {
      const service = await updateService(prisma, id, updateData);
      res.json(service);
    } catch (err) {
      const error = err as AppError;
      if (error.statusCode === 404) {
        res.status(404).json({ error: error.message });
        return;
      }
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // DELETE /api/services/:id — ADMIN or ADVISOR only (hard-delete)
  router.delete('/:id', requireRole('ADMIN', 'ADVISOR'), async (req, res): Promise<void> => {
    const id = req.params['id'] as string;

    try {
      await deleteService(prisma, id);
      res.json({ message: 'Service deleted successfully' });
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
