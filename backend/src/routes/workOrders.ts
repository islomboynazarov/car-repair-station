import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { WorkOrderStatus, Prisma } from '@prisma/client';
import { prisma } from '../prisma';
import { verifyToken, requireRole } from '../middleware/auth';
import {
  WorkOrderStateMachine,
  WorkOrderStateMachineError,
} from '../services/WorkOrderStateMachine';
import lineItemsRouter from './lineItems';

const router = Router();

// All routes require authentication
router.use(verifyToken);

const createWorkOrderSchema = z.object({
  vehicleId: z.string().min(1),
  complaint: z.string().min(1),
  mechanicId: z.string().optional(),
  intakeDate: z.string().optional(),
});

const updateWorkOrderSchema = z.object({
  complaint: z.string().min(1).optional(),
  diagnosticNotes: z.string().optional(),
  mechanicId: z.string().nullable().optional(),
});

const transitionSchema = z.object({
  targetStatus: z.nativeEnum(WorkOrderStatus),
  reason: z.string().optional(),
});

const getWorkOrdersQuerySchema = z.object({
  status: z.nativeEnum(WorkOrderStatus).optional(),
  mechanicId: z.string().optional(),
  vehicleId: z.string().optional(),
  dateFrom: z.string().refine(d => !isNaN(Date.parse(d)), { message: 'Invalid date' }).optional(),
  dateTo: z.string().refine(d => !isNaN(Date.parse(d)), { message: 'Invalid date' }).optional(),
});

// GET /api/work-orders — list with optional filters
router.get('/', async (req: Request, res: Response): Promise<void> => {
  const queryResult = getWorkOrdersQuerySchema.safeParse(req.query);
  if (!queryResult.success) {
    res.status(400).json({ error: 'Validation error', details: queryResult.error.errors });
    return;
  }
  const { status, mechanicId, vehicleId, dateFrom, dateTo } = queryResult.data;

  try {
    const where: Prisma.WorkOrderWhereInput = {};

    if (status) {
      where.status = status;
    }
    if (mechanicId) {
      where.mechanicId = mechanicId;
    }
    if (vehicleId) {
      where.vehicleId = vehicleId;
    }

    const intakeFilter: Prisma.DateTimeFilter<'WorkOrder'> = {};
    if (dateFrom) {
      intakeFilter.gte = new Date(dateFrom);
    }
    if (dateTo) {
      intakeFilter.lte = new Date(dateTo);
    }
    if (Object.keys(intakeFilter).length > 0) {
      where.intakeDate = intakeFilter;
    }

    const workOrders = await prisma.workOrder.findMany({
      where,
      orderBy: { intakeDate: 'desc' },
    });
    res.json(workOrders);
  } catch (_err) {
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/work-orders — create (ADMIN or ADVISOR only)
router.post(
  '/',
  requireRole('ADMIN', 'ADVISOR'),
  async (req: Request, res: Response): Promise<void> => {
    const parsed = createWorkOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Validation error', details: parsed.error.errors });
      return;
    }

    try {
      const { vehicleId, complaint, mechanicId, intakeDate } = parsed.data;

      // 4a: Validate vehicleId exists and is not soft-deleted
      const vehicle = await prisma.vehicle.findUnique({ where: { id: vehicleId } });
      if (!vehicle || vehicle.deletedAt !== null) {
        res.status(404).json({ error: 'Vehicle not found' });
        return;
      }

      // 4c: Validate mechanicId exists if provided
      if (mechanicId) {
        const mechanic = await prisma.employee.findUnique({ where: { id: mechanicId } });
        if (!mechanic) {
          res.status(404).json({ error: 'Mechanic not found' });
          return;
        }
      }

      // 4b: advisorId comes from the JWT, not from the request body
      const advisorId = req.user!.sub;

      const workOrder = await prisma.workOrder.create({
        data: {
          vehicleId,
          advisorId,
          complaint,
          mechanicId,
          status: 'APPOINTMENT',
          ...(intakeDate ? { intakeDate: new Date(intakeDate) } : {}),
        },
      });
      res.status(201).json(workOrder);
    } catch (_err) {
      res.status(500).json({ error: 'Internal server error' });
    }
  }
);

// GET /api/work-orders/:id — get with relations
// NOTE: this must come BEFORE the /:id/transition route and line-items mount so Express
// tries literal segments first. Express Router already prefers literal path segments
// over param-only segments when mounted via router.use, so ordering here is fine.
router.get('/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const id = req.params['id'] as string;

    const workOrder = await prisma.workOrder.findUnique({
      where: { id },
      include: {
        vehicle: true,
        advisor: true,
        mechanic: true,
        lineItems: true,
        payments: true,
        auditLogs: { orderBy: { createdAt: 'asc' } },
      },
    });

    if (!workOrder) {
      res.status(404).json({ error: 'Work order not found' });
      return;
    }

    res.json(workOrder);
  } catch (_err) {
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PATCH /api/work-orders/:id — update complaint/diagnosticNotes/mechanicId (ADMIN/ADVISOR only)
router.patch(
  '/:id',
  requireRole('ADMIN', 'ADVISOR'),
  async (req: Request, res: Response): Promise<void> => {
    const parsed = updateWorkOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Validation error', details: parsed.error.errors });
      return;
    }

    try {
      const id = req.params['id'] as string;

      const existing = await prisma.workOrder.findUnique({ where: { id } });
      if (!existing) {
        res.status(404).json({ error: 'Work order not found' });
        return;
      }

      if (parsed.data.mechanicId) {
        const mechanic = await prisma.employee.findUnique({ where: { id: parsed.data.mechanicId } });
        if (!mechanic) {
          res.status(404).json({ error: 'Mechanic not found' });
          return;
        }
      }

      const workOrder = await prisma.workOrder.update({
        where: { id },
        data: parsed.data,
      });
      res.json(workOrder);
    } catch (_err) {
      res.status(500).json({ error: 'Internal server error' });
    }
  }
);

// POST /api/work-orders/:id/transition — advance/rollback status (ADMIN/ADVISOR only)
// MECHANIC access will be relaxed in INC-09 per the RBAC permission matrix.
router.post(
  '/:id/transition',
  requireRole('ADMIN', 'ADVISOR'),
  async (req: Request, res: Response): Promise<void> => {
    const parsed = transitionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Validation error', details: parsed.error.errors });
      return;
    }

    try {
      const id = req.params['id'] as string;
      const { targetStatus, reason } = parsed.data;

      // 1. Fetch the work order (required by TS type system; state machine re-reads inside tx)
      const workOrder = await prisma.workOrder.findUnique({ where: { id } });
      if (!workOrder) {
        res.status(404).json({ error: 'Work order not found' });
        return;
      }

      // 2. Fetch the acting employee
      const actor = await prisma.employee.findUnique({ where: { id: req.user!.sub } });
      if (!actor) {
        res.status(401).json({ error: 'Actor employee not found' });
        return;
      }

      // 3. Delegate ALL transition logic to the state machine (CLAUDE.md non-negotiable)
      const updated = await WorkOrderStateMachine.transition(workOrder, targetStatus, actor, reason);
      res.json(updated);
    } catch (err) {
      if (err instanceof WorkOrderStateMachineError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'Internal server error' });
    }
  }
);

// Mount line-items sub-router (mergeParams: true in lineItemsRouter lets it read :id)
router.use('/:id/line-items', lineItemsRouter);

export default router;
