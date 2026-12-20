import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '../prisma';
import { verifyToken, requireRole } from '../middleware/auth';

const router = Router();

// All routes require authentication
router.use(verifyToken);

const createPartSchema = z.object({
  sku: z.string().min(1),
  name: z.string().min(1),
  purchasePrice: z.number().nonnegative(),
  salePrice: z.number().nonnegative(),
});

const updatePartSchema = z.object({
  sku: z.string().min(1).optional(),
  name: z.string().min(1).optional(),
  purchasePrice: z.number().nonnegative().optional(),
  salePrice: z.number().nonnegative().optional(),
});

// GET /api/parts — list all parts (optionally filter by ?sku= or ?name=)
router.get('/', async (req: Request, res: Response): Promise<void> => {
  try {
    const { sku, name } = req.query;

    const where: Prisma.PartWhereInput = {};

    if (sku && typeof sku === 'string') {
      where.sku = { contains: sku };
    }
    if (name && typeof name === 'string') {
      where.name = { contains: name };
    }

    const parts = await prisma.part.findMany({ where, orderBy: { name: 'asc' } });
    res.json(parts);
  } catch (_err) {
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/parts — create (ADMIN or ADVISOR only)
router.post(
  '/',
  requireRole('ADMIN', 'ADVISOR'),
  async (req: Request, res: Response): Promise<void> => {
    const parsed = createPartSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Validation error', details: parsed.error.errors });
      return;
    }

    try {
      const part = await prisma.part.create({ data: parsed.data });
      res.status(201).json(part);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        res.status(409).json({ error: 'Part with this SKU already exists' });
        return;
      }
      res.status(500).json({ error: 'Internal server error' });
    }
  }
);

// GET /api/parts/:id — get by id
router.get('/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const id = req.params['id'] as string;

    const part = await prisma.part.findUnique({ where: { id } });
    if (!part) {
      res.status(404).json({ error: 'Part not found' });
      return;
    }

    res.json(part);
  } catch (_err) {
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PATCH /api/parts/:id — update (ADMIN or ADVISOR only)
router.patch(
  '/:id',
  requireRole('ADMIN', 'ADVISOR'),
  async (req: Request, res: Response): Promise<void> => {
    const parsed = updatePartSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Validation error', details: parsed.error.errors });
      return;
    }

    try {
      const id = req.params['id'] as string;

      const existing = await prisma.part.findUnique({ where: { id } });
      if (!existing) {
        res.status(404).json({ error: 'Part not found' });
        return;
      }

      const part = await prisma.part.update({
        where: { id },
        data: parsed.data,
      });
      res.json(part);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        res.status(409).json({ error: 'Part with this SKU already exists' });
        return;
      }
      res.status(500).json({ error: 'Internal server error' });
    }
  }
);

// DELETE /api/parts/:id — hard delete (ADMIN or ADVISOR only)
router.delete(
  '/:id',
  requireRole('ADMIN', 'ADVISOR'),
  async (req: Request, res: Response): Promise<void> => {
    try {
      const id = req.params['id'] as string;

      const existing = await prisma.part.findUnique({ where: { id } });
      if (!existing) {
        res.status(404).json({ error: 'Part not found' });
        return;
      }

      // Check if any line items reference this part
      const lineItemCount = await prisma.lineItem.count({
        where: { partId: id },
      });
      if (lineItemCount > 0) {
        res.status(409).json({ error: 'Part is referenced by existing line items and cannot be deleted' });
        return;
      }

      await prisma.part.delete({ where: { id } });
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
