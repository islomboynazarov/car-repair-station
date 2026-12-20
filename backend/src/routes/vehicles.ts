import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '../prisma';
import { verifyToken, requireRole } from '../middleware/auth';

const router = Router();

// All routes require authentication
router.use(verifyToken);

const createVehicleSchema = z.object({
  customerId: z.string().min(1),
  make: z.string().min(1),
  model: z.string().min(1),
  year: z.number().int().min(1900).max(2200),
  vin: z.string().min(1),
  licensePlate: z.string().min(1),
  mileage: z.number().int().min(0),
  color: z.string().min(1),
  photoUrl: z.string().url().optional(),
});

const updateVehicleSchema = z.object({
  make: z.string().min(1).optional(),
  model: z.string().min(1).optional(),
  year: z.number().int().min(1900).max(2200).optional(),
  vin: z.string().min(1).optional(),
  licensePlate: z.string().min(1).optional(),
  mileage: z.number().int().min(0).optional(),
  color: z.string().min(1).optional(),
  photoUrl: z.string().url().nullable().optional(),
});

function isUniqueConstraintError(err: unknown): boolean {
  return (
    err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002'
  );
}

// GET /api/vehicles — search by optional ?vin= and ?licensePlate= (partial match)
router.get('/', async (req: Request, res: Response): Promise<void> => {
  try {
    const { vin, licensePlate } = req.query;

    const where: Prisma.VehicleWhereInput = { deletedAt: null };

    if (vin && typeof vin === 'string') {
      where.vin = { contains: vin };
    }
    if (licensePlate && typeof licensePlate === 'string') {
      where.licensePlate = { contains: licensePlate };
    }

    const vehicles = await prisma.vehicle.findMany({ where });
    res.json(vehicles);
  } catch (_err) {
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/vehicles — create vehicle (ADMIN or ADVISOR only)
router.post(
  '/',
  requireRole('ADMIN', 'ADVISOR'),
  async (req: Request, res: Response): Promise<void> => {
    const parsed = createVehicleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Validation error', details: parsed.error.errors });
      return;
    }

    try {
      const customer = await prisma.customer.findUnique({ where: { id: parsed.data.customerId } });
      if (!customer || customer.deletedAt !== null) {
        res.status(404).json({ error: 'Customer not found' });
        return;
      }

      const vehicle = await prisma.vehicle.create({ data: parsed.data });
      res.status(201).json(vehicle);
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        res.status(409).json({ error: 'VIN already exists' });
        return;
      }
      res.status(500).json({ error: 'Internal server error' });
    }
  }
);

// GET /api/vehicles/:id/history — not yet implemented (INC-08)
// (defined before /:id to avoid route conflict)
router.get('/:id/history', (_req: Request, res: Response): void => {
  res.status(501).json({ error: 'Not implemented' });
});

// GET /api/vehicles/:id — get by id
router.get('/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const id = req.params['id'] as string;

    const vehicle = await prisma.vehicle.findUnique({ where: { id } });
    if (!vehicle || vehicle.deletedAt !== null) {
      res.status(404).json({ error: 'Vehicle not found' });
      return;
    }

    res.json(vehicle);
  } catch (_err) {
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PATCH /api/vehicles/:id — update (ADMIN or ADVISOR only)
router.patch(
  '/:id',
  requireRole('ADMIN', 'ADVISOR'),
  async (req: Request, res: Response): Promise<void> => {
    const parsed = updateVehicleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Validation error', details: parsed.error.errors });
      return;
    }

    try {
      const id = req.params['id'] as string;

      const existing = await prisma.vehicle.findUnique({ where: { id } });
      if (!existing || existing.deletedAt !== null) {
        res.status(404).json({ error: 'Vehicle not found' });
        return;
      }

      const vehicle = await prisma.vehicle.update({
        where: { id },
        data: parsed.data,
      });
      res.json(vehicle);
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        res.status(409).json({ error: 'VIN already exists' });
        return;
      }
      res.status(500).json({ error: 'Internal server error' });
    }
  }
);

// DELETE /api/vehicles/:id — soft-delete (ADMIN or ADVISOR only)
router.delete(
  '/:id',
  requireRole('ADMIN', 'ADVISOR'),
  async (req: Request, res: Response): Promise<void> => {
    try {
      const id = req.params['id'] as string;

      const existing = await prisma.vehicle.findUnique({ where: { id } });
      if (!existing || existing.deletedAt !== null) {
        res.status(404).json({ error: 'Vehicle not found' });
        return;
      }

      const vehicle = await prisma.vehicle.update({
        where: { id },
        data: { deletedAt: new Date() },
      });
      res.json(vehicle);
    } catch (_err) {
      res.status(500).json({ error: 'Internal server error' });
    }
  }
);

export default router;
