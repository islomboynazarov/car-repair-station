/**
 * Work Order routes — INC-08.
 *
 * RBAC:
 *   GET  /           — any authenticated role
 *   GET  /:id        — any authenticated role
 *   POST /           — ADMIN or ADVISOR
 *   PATCH /:id       — ADMIN or ADVISOR
 *
 * Query filters for GET /:
 *   ?status=         WorkOrderStatus enum value
 *   ?mechanicId=     Employee ID
 *   ?vehicleId=      Vehicle ID
 *   ?from=           ISO-8601 date string (intakeDate >= from)
 *   ?to=             ISO-8601 date string (intakeDate <= to)
 */

import { Router } from 'express';
import { PrismaClient, WorkOrderStatus } from '@prisma/client';
import { requireRole } from '../middleware/requireRole';
import { requireAssignedMechanic } from '../middleware/requireAssignedMechanic';
import {
  createWorkOrder,
  listWorkOrders,
  getWorkOrderById,
  updateWorkOrder,
  transitionStatus,
} from '../services/WorkOrderService';
import { EmployeeRole } from '../types/workOrder';

// All valid WorkOrderStatus values for query-param validation
const VALID_STATUSES = new Set<string>([
  'Appointment', 'WorkOrder', 'InProgress', 'OnHold',
  'Ready', 'Paid', 'Closed', 'Cancelled',
]);

export function createWorkOrderRouter(prisma: PrismaClient): Router {
  const router = Router();

  // -------------------------------------------------------------------------
  // GET /api/work-orders
  // Returns all work orders, optionally filtered.
  // -------------------------------------------------------------------------
  router.get('/', async (req, res): Promise<void> => {
    const { status, mechanicId, vehicleId, from, to } = req.query;

    // Validate status if provided
    if (status !== undefined) {
      if (typeof status !== 'string' || !VALID_STATUSES.has(status)) {
        res.status(400).json({
          error:   'Invalid status value',
          details: `status must be one of: ${[...VALID_STATUSES].join(', ')}`,
        });
        return;
      }
    }

    // Validate date strings if provided
    let fromDate: Date | undefined;
    let toDate: Date | undefined;
    if (from !== undefined) {
      fromDate = new Date(from as string);
      if (isNaN(fromDate.getTime())) {
        res.status(400).json({ error: 'Invalid from date', details: 'from must be a valid ISO-8601 date string' });
        return;
      }
    }
    if (to !== undefined) {
      toDate = new Date(to as string);
      if (isNaN(toDate.getTime())) {
        res.status(400).json({ error: 'Invalid to date', details: 'to must be a valid ISO-8601 date string' });
        return;
      }
    }

    try {
      const workOrders = await listWorkOrders(prisma, {
        ...(status     && { status:     status as WorkOrderStatus }),
        ...(mechanicId && typeof mechanicId === 'string' && { mechanicId }),
        ...(vehicleId  && typeof vehicleId  === 'string' && { vehicleId  }),
        ...(fromDate   && { from: fromDate }),
        ...(toDate     && { to:   toDate   }),
      });
      res.json(workOrders);
    } catch (err) {
      const error = err as Error & { statusCode?: number };
      res.status(error.statusCode ?? 500).json({ error: error.message });
    }
  });

  // -------------------------------------------------------------------------
  // GET /api/work-orders/:id/audit-log
  // Returns all AuditLog entries for the work order in ascending createdAt order.
  // Returns 404 if work order not found.
  // Must be declared before /:id to avoid route shadowing.
  // -------------------------------------------------------------------------
  router.get('/:id/audit-log', async (req, res): Promise<void> => {
    try {
      const workOrderId = req.params['id'] as string;

      // Verify the work order exists
      const workOrder = await prisma.workOrder.findUnique({
        where: { id: workOrderId },
      });
      if (!workOrder) {
        res.status(404).json({ error: `Work order '${workOrderId}' not found` });
        return;
      }

      // Return all audit log entries in ascending createdAt order
      const auditLogs = await prisma.auditLog.findMany({
        where: { workOrderId },
        orderBy: { createdAt: 'asc' },
      });

      res.json(auditLogs);
    } catch (err) {
      const error = err as Error & { statusCode?: number };
      res.status(error.statusCode ?? 500).json({ error: error.message });
    }
  });

  // -------------------------------------------------------------------------
  // GET /api/work-orders/:id
  // Returns a single work order with lineItems and payments.
  // -------------------------------------------------------------------------
  router.get('/:id', async (req, res): Promise<void> => {
    try {
      const workOrder = await getWorkOrderById(prisma, req.params['id'] as string);
      res.json(workOrder);
    } catch (err) {
      const error = err as Error & { statusCode?: number };
      res.status(error.statusCode ?? 500).json({ error: error.message });
    }
  });

  // -------------------------------------------------------------------------
  // POST /api/work-orders
  // Creates a new work order with status Appointment.
  // Requires ADMIN or ADVISOR role.
  // -------------------------------------------------------------------------
  router.post('/', requireRole('ADMIN', 'ADVISOR'), async (req, res): Promise<void> => {
    const { vehicleId, advisorId, mechanicId, complaint, diagnosticNotes, intakeDate } = req.body as {
      vehicleId?:       unknown;
      advisorId?:       unknown;
      mechanicId?:      unknown;
      complaint?:       unknown;
      diagnosticNotes?: unknown;
      intakeDate?:      unknown;
    };

    // Required fields
    if (typeof vehicleId !== 'string' || vehicleId.trim() === '') {
      res.status(400).json({ error: 'vehicleId is required', details: 'vehicleId must be a non-empty string' });
      return;
    }
    if (typeof advisorId !== 'string' || advisorId.trim() === '') {
      res.status(400).json({ error: 'advisorId is required', details: 'advisorId must be a non-empty string' });
      return;
    }
    if (typeof complaint !== 'string' || complaint.trim() === '') {
      res.status(400).json({ error: 'complaint is required', details: 'complaint must be a non-empty string' });
      return;
    }

    // Optional fields
    if (mechanicId !== undefined && mechanicId !== null && typeof mechanicId !== 'string') {
      res.status(400).json({ error: 'Invalid field', details: 'mechanicId must be a string or null' });
      return;
    }
    if (diagnosticNotes !== undefined && diagnosticNotes !== null && typeof diagnosticNotes !== 'string') {
      res.status(400).json({ error: 'Invalid field', details: 'diagnosticNotes must be a string or null' });
      return;
    }

    let intakeDateParsed: Date | undefined;
    if (intakeDate !== undefined) {
      intakeDateParsed = new Date(intakeDate as string);
      if (isNaN(intakeDateParsed.getTime())) {
        res.status(400).json({ error: 'Invalid intakeDate', details: 'intakeDate must be a valid ISO-8601 date string' });
        return;
      }
    }

    try {
      const workOrder = await createWorkOrder(prisma, {
        vehicleId:       vehicleId.trim(),
        advisorId:       advisorId.trim(),
        mechanicId:      typeof mechanicId === 'string' ? mechanicId.trim() : undefined,
        complaint:       complaint.trim(),
        diagnosticNotes: typeof diagnosticNotes === 'string' ? diagnosticNotes.trim() : undefined,
        intakeDate:      intakeDateParsed,
      });
      res.status(201).json(workOrder);
    } catch (err) {
      const error = err as Error & { statusCode?: number };
      res.status(error.statusCode ?? 500).json({ error: error.message });
    }
  });

  // -------------------------------------------------------------------------
  // PATCH /api/work-orders/:id/status
  // Transitions a work order status via WorkOrderStateMachine.
  // - Forward transitions: any authenticated role; MECHANICs restricted to
  //   their assigned work orders via requireAssignedMechanic middleware.
  // - Rollbacks: ADMIN only (enforced by state machine).
  //
  // Body: { status, cancelReason?, reason? }
  // -------------------------------------------------------------------------
  router.patch(
    '/:id/status',
    requireAssignedMechanic(prisma),
    async (req, res): Promise<void> => {
      const workOrderId = req.params['id'] as string;
      const actorId     = req.user!.id;
      const actorRole   = req.user!.role as EmployeeRole;

      const { status, cancelReason, reason } = req.body as {
        status?:       unknown;
        cancelReason?: unknown;
        reason?:       unknown;
      };

      // Validate required status field
      if (typeof status !== 'string' || !VALID_STATUSES.has(status)) {
        res.status(400).json({
          error:   'status is required',
          details: `status must be one of: ${[...VALID_STATUSES].join(', ')}`,
        });
        return;
      }

      // Validate optional string fields
      if (cancelReason !== undefined && cancelReason !== null && typeof cancelReason !== 'string') {
        res.status(400).json({ error: 'Invalid field', details: 'cancelReason must be a string' });
        return;
      }
      if (reason !== undefined && reason !== null && typeof reason !== 'string') {
        res.status(400).json({ error: 'Invalid field', details: 'reason must be a string' });
        return;
      }

      try {
        const updated = await transitionStatus(
          prisma,
          workOrderId,
          actorId,
          actorRole,
          status as WorkOrderStatus,
          {
            cancelReason: typeof cancelReason === 'string' ? cancelReason : undefined,
            reason:       typeof reason       === 'string' ? reason       : undefined,
          },
        );
        res.json(updated);
      } catch (err) {
        const error = err as Error & { statusCode?: number };
        res.status(error.statusCode ?? 500).json({ error: error.message });
      }
    },
  );

  // -------------------------------------------------------------------------
  // PATCH /api/work-orders/:id
  // Updates metadata fields of a work order.
  // Requires ADMIN or ADVISOR role.
  // -------------------------------------------------------------------------
  router.patch('/:id', requireRole('ADMIN', 'ADVISOR'), async (req, res): Promise<void> => {
    const { complaint, diagnosticNotes, mechanicId, advisorId } = req.body as {
      complaint?:       unknown;
      diagnosticNotes?: unknown;
      mechanicId?:      unknown;
      advisorId?:       unknown;
    };

    if (complaint === undefined && diagnosticNotes === undefined && mechanicId === undefined && advisorId === undefined) {
      res.status(400).json({ error: 'No fields to update', details: 'Provide at least one of: complaint, diagnosticNotes, mechanicId, advisorId' });
      return;
    }

    if (complaint !== undefined && (typeof complaint !== 'string' || complaint.trim() === '')) {
      res.status(400).json({ error: 'Invalid field', details: 'complaint must be a non-empty string' });
      return;
    }
    if (diagnosticNotes !== undefined && diagnosticNotes !== null && typeof diagnosticNotes !== 'string') {
      res.status(400).json({ error: 'Invalid field', details: 'diagnosticNotes must be a string or null' });
      return;
    }
    if (mechanicId !== undefined && mechanicId !== null && typeof mechanicId !== 'string') {
      res.status(400).json({ error: 'Invalid field', details: 'mechanicId must be a string or null' });
      return;
    }
    if (advisorId !== undefined && (typeof advisorId !== 'string' || advisorId.trim() === '')) {
      res.status(400).json({ error: 'Invalid field', details: 'advisorId must be a non-empty string' });
      return;
    }

    try {
      const updated = await updateWorkOrder(prisma, req.params['id'] as string, {
        ...(complaint       !== undefined && { complaint:       (complaint as string).trim() }),
        ...(diagnosticNotes !== undefined && { diagnosticNotes: diagnosticNotes === null ? null : (diagnosticNotes as string).trim() }),
        ...(mechanicId      !== undefined && { mechanicId:      mechanicId === null ? null : (mechanicId as string).trim() }),
        ...(advisorId       !== undefined && { advisorId:       (advisorId as string).trim() }),
      });
      res.json(updated);
    } catch (err) {
      const error = err as Error & { statusCode?: number };
      res.status(error.statusCode ?? 500).json({ error: error.message });
    }
  });

  return router;
}
