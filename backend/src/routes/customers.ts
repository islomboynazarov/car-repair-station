import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '../prisma';
import { verifyToken, requireRole } from '../middleware/auth';

const router = Router();

// All routes require authentication
router.use(verifyToken);

const createCustomerSchema = z.object({
  fullName: z.string().min(1),
  phone: z.string().min(1),
  email: z.string().email().optional(),
});

const updateCustomerSchema = z.object({
  fullName: z.string().min(1).optional(),
  phone: z.string().min(1).optional(),
  email: z.string().email().nullable().optional(),
});

// GET /api/customers — search by optional ?name= or ?fullName= and ?phone= (partial, case-insensitive via SQLite LIKE)
router.get('/', async (req: Request, res: Response): Promise<void> => {
  try {
    const { name, fullName, phone } = req.query;

    const where: Prisma.CustomerWhereInput = { deletedAt: null };

    const nameFilter = (fullName as string | undefined) || (name as string | undefined);
    if (nameFilter && typeof nameFilter === 'string') {
      where.fullName = { contains: nameFilter };
    }
    if (phone && typeof phone === 'string') {
      where.phone = { contains: phone };
    }

    const customers = await prisma.customer.findMany({ where, orderBy: { createdAt: 'desc' } });
    res.json(customers);
  } catch (_err) {
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/customers — create (ADMIN or ADVISOR only)
router.post(
  '/',
  requireRole('ADMIN', 'ADVISOR'),
  async (req: Request, res: Response): Promise<void> => {
    const parsed = createCustomerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Validation error', details: parsed.error.errors });
      return;
    }

    try {
      const customer = await prisma.customer.create({ data: parsed.data });
      res.status(201).json(customer);
    } catch (_err) {
      res.status(500).json({ error: 'Internal server error' });
    }
  }
);

// GET /api/customers/:id/vehicles — list active vehicles for customer
// (defined before /:id so Express matches the more specific route first)
router.get('/:id/vehicles', async (req: Request, res: Response): Promise<void> => {
  try {
    const id = req.params['id'] as string;

    const customer = await prisma.customer.findUnique({ where: { id } });
    if (!customer || customer.deletedAt !== null) {
      res.status(404).json({ error: 'Customer not found' });
      return;
    }

    const vehicles = await prisma.vehicle.findMany({
      where: { customerId: id, deletedAt: null },
    });
    res.json(vehicles);
  } catch (_err) {
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/customers/:id — get by id
router.get('/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const id = req.params['id'] as string;

    const customer = await prisma.customer.findUnique({ where: { id } });
    if (!customer || customer.deletedAt !== null) {
      res.status(404).json({ error: 'Customer not found' });
      return;
    }

    res.json(customer);
  } catch (_err) {
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PATCH /api/customers/:id — update (ADMIN or ADVISOR only)
router.patch(
  '/:id',
  requireRole('ADMIN', 'ADVISOR'),
  async (req: Request, res: Response): Promise<void> => {
    const parsed = updateCustomerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Validation error', details: parsed.error.errors });
      return;
    }

    try {
      const id = req.params['id'] as string;

      const existing = await prisma.customer.findUnique({ where: { id } });
      if (!existing || existing.deletedAt !== null) {
        res.status(404).json({ error: 'Customer not found' });
        return;
      }

      const customer = await prisma.customer.update({
        where: { id },
        data: parsed.data,
      });
      res.json(customer);
    } catch (_err) {
      res.status(500).json({ error: 'Internal server error' });
    }
  }
);

// DELETE /api/customers/:id — soft-delete (ADMIN or ADVISOR only)
router.delete(
  '/:id',
  requireRole('ADMIN', 'ADVISOR'),
  async (req: Request, res: Response): Promise<void> => {
    try {
      const id = req.params['id'] as string;

      const existing = await prisma.customer.findUnique({ where: { id } });
      if (!existing || existing.deletedAt !== null) {
        res.status(404).json({ error: 'Customer not found' });
        return;
      }

      const customer = await prisma.customer.update({
        where: { id },
        data: { deletedAt: new Date() },
      });
      res.json(customer);
    } catch (_err) {
      res.status(500).json({ error: 'Internal server error' });
    }
  }
);

export default router;
