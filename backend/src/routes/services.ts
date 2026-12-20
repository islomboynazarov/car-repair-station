import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '../prisma';
import { verifyToken, requireRole } from '../middleware/auth';

const router = Router();

// All routes require authentication
router.use(verifyToken);

const createServiceSchema = z.object({
  code: z.string().min(1),
  name: z.string().min(1),
  standardHours: z.number().nonnegative(),
  price: z.number().nonnegative(),
});

const updateServiceSchema = z.object({
  code: z.string().min(1).optional(),
  name: z.string().min(1).optional(),
  standardHours: z.number().nonnegative().optional(),
  price: z.number().nonnegative().optional(),
});

// GET /api/services — list all services (optionally filter by ?code= or ?name=)
router.get('/', async (req: Request, res: Response): Promise<void> => {
  try {
    const { code, name } = req.query;

    const where: Prisma.ServiceWhereInput = {};

    if (code && typeof code === 'string') {
      where.code = { contains: code };
    }
    if (name && typeof name === 'string') {
      where.name = { contains: name };
    }

    const services = await prisma.service.findMany({ where, orderBy: { name: 'asc' } });
    res.json(services);
  } catch (_err) {
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/services — create (ADMIN or ADVISOR only)
router.post(
  '/',
  requireRole('ADMIN', 'ADVISOR'),
  async (req: Request, res: Response): Promise<void> => {
    const parsed = createServiceSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Validation error', details: parsed.error.errors });
      return;
    }

    try {
      const service = await prisma.service.create({ data: parsed.data });
      res.status(201).json(service);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        res.status(409).json({ error: 'Service with this code already exists' });
        return;
      }
      res.status(500).json({ error: 'Internal server error' });
    }
  }
);

// GET /api/services/:id — get by id
router.get('/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const id = req.params['id'] as string;

    const service = await prisma.service.findUnique({ where: { id } });
    if (!service) {
      res.status(404).json({ error: 'Service not found' });
      return;
    }

    res.json(service);
  } catch (_err) {
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PATCH /api/services/:id — update (ADMIN or ADVISOR only)
router.patch(
  '/:id',
  requireRole('ADMIN', 'ADVISOR'),
  async (req: Request, res: Response): Promise<void> => {
    const parsed = updateServiceSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Validation error', details: parsed.error.errors });
      return;
    }

    try {
      const id = req.params['id'] as string;

      const existing = await prisma.service.findUnique({ where: { id } });
      if (!existing) {
        res.status(404).json({ error: 'Service not found' });
        return;
      }

      const service = await prisma.service.update({
        where: { id },
        data: parsed.data,
      });
      res.json(service);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        res.status(409).json({ error: 'Service with this code already exists' });
        return;
      }
      res.status(500).json({ error: 'Internal server error' });
    }
  }
);

// DELETE /api/services/:id — hard delete (ADMIN or ADVISOR only)
router.delete(
  '/:id',
  requireRole('ADMIN', 'ADVISOR'),
  async (req: Request, res: Response): Promise<void> => {
    try {
      const id = req.params['id'] as string;

      const existing = await prisma.service.findUnique({ where: { id } });
      if (!existing) {
        res.status(404).json({ error: 'Service not found' });
        return;
      }

      // Check if any line items reference this service
      const lineItemCount = await prisma.lineItem.count({
        where: { serviceId: id },
      });
      if (lineItemCount > 0) {
        res.status(409).json({ error: 'Service is referenced by existing line items and cannot be deleted' });
        return;
      }

      await prisma.service.delete({ where: { id } });
      res.json({ message: 'Deleted' });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025') {
        res.status(404).json({ error: 'Not found' });
        return;
      }
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2003') {
        res.status(409).json({ error: 'Referenced by existing line items and cannot be deleted' });
        return;
      }
      res.status(500).json({ error: 'Internal server error' });
    }
  }
);

export default router;
