"use strict";
/**
 * Line Item routes — INC-08.
 *
 * Mounted at /api/work-orders so the router handles:
 *   POST   /:id/line-items
 *   PATCH  /:id/line-items/:liId
 *   DELETE /:id/line-items/:liId
 *
 * RBAC:
 *   Any authenticated role may call these endpoints.
 *   MECHANICs can only mutate line items on work orders assigned to them
 *   (enforced by requireAssignedMechanic middleware).
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.createLineItemRouter = createLineItemRouter;
const express_1 = require("express");
const requireAssignedMechanic_1 = require("../middleware/requireAssignedMechanic");
const WorkOrderService_1 = require("../services/WorkOrderService");
const VALID_TYPES = new Set(['SERVICE', 'PART']);
function createLineItemRouter(prisma) {
    // mergeParams: true lets this router see `:id` defined in the parent scope
    const router = (0, express_1.Router)({ mergeParams: true });
    // -------------------------------------------------------------------------
    // POST /:id/line-items
    // Adds a line item, recalculates totalAmount, writes AMOUNT_CHANGE audit log.
    // -------------------------------------------------------------------------
    router.post('/:id/line-items', (0, requireAssignedMechanic_1.requireAssignedMechanic)(prisma), async (req, res) => {
        const workOrderId = req.params['id'];
        const actorId = req.user.id;
        const { type, serviceId, partId, performerId, quantity, unitPrice } = req.body;
        // Validate type
        if (typeof type !== 'string' || !VALID_TYPES.has(type)) {
            res.status(400).json({ error: 'type is required', details: 'type must be SERVICE or PART' });
            return;
        }
        // Validate quantity
        if (typeof quantity !== 'number' || isNaN(quantity) || quantity <= 0) {
            res.status(400).json({ error: 'quantity is required', details: 'quantity must be a positive number' });
            return;
        }
        // Validate unitPrice
        if (typeof unitPrice !== 'number' || isNaN(unitPrice) || unitPrice < 0) {
            res.status(400).json({ error: 'unitPrice is required', details: 'unitPrice must be a non-negative number' });
            return;
        }
        // Type-specific validation
        if (type === 'SERVICE' && serviceId !== undefined && serviceId !== null && typeof serviceId !== 'string') {
            res.status(400).json({ error: 'Invalid field', details: 'serviceId must be a string' });
            return;
        }
        if (type === 'PART' && partId !== undefined && partId !== null && typeof partId !== 'string') {
            res.status(400).json({ error: 'Invalid field', details: 'partId must be a string' });
            return;
        }
        if (performerId !== undefined && performerId !== null && typeof performerId !== 'string') {
            res.status(400).json({ error: 'Invalid field', details: 'performerId must be a string' });
            return;
        }
        try {
            const updated = await (0, WorkOrderService_1.addLineItem)(prisma, workOrderId, actorId, {
                type: type,
                serviceId: typeof serviceId === 'string' ? serviceId : undefined,
                partId: typeof partId === 'string' ? partId : undefined,
                performerId: typeof performerId === 'string' ? performerId : undefined,
                quantity: quantity,
                unitPrice: unitPrice,
            });
            res.status(201).json(updated);
        }
        catch (err) {
            const error = err;
            res.status(error.statusCode ?? 500).json({ error: error.message });
        }
    });
    // -------------------------------------------------------------------------
    // PATCH /:id/line-items/:liId
    // Updates quantity/unitPrice, recalculates totalAmount, writes audit log.
    // -------------------------------------------------------------------------
    router.patch('/:id/line-items/:liId', (0, requireAssignedMechanic_1.requireAssignedMechanic)(prisma), async (req, res) => {
        const workOrderId = req.params['id'];
        const lineItemId = req.params['liId'];
        const actorId = req.user.id;
        const { quantity, unitPrice } = req.body;
        if (quantity === undefined && unitPrice === undefined) {
            res.status(400).json({ error: 'No fields to update', details: 'Provide at least one of: quantity, unitPrice' });
            return;
        }
        if (quantity !== undefined && (typeof quantity !== 'number' || isNaN(quantity) || quantity <= 0)) {
            res.status(400).json({ error: 'Invalid field', details: 'quantity must be a positive number' });
            return;
        }
        if (unitPrice !== undefined && (typeof unitPrice !== 'number' || isNaN(unitPrice) || unitPrice < 0)) {
            res.status(400).json({ error: 'Invalid field', details: 'unitPrice must be a non-negative number' });
            return;
        }
        try {
            const updated = await (0, WorkOrderService_1.updateLineItem)(prisma, workOrderId, lineItemId, actorId, {
                ...(quantity !== undefined && { quantity: quantity }),
                ...(unitPrice !== undefined && { unitPrice: unitPrice }),
            });
            res.json(updated);
        }
        catch (err) {
            const error = err;
            res.status(error.statusCode ?? 500).json({ error: error.message });
        }
    });
    // -------------------------------------------------------------------------
    // DELETE /:id/line-items/:liId
    // Removes a line item, recalculates totalAmount, writes audit log.
    // -------------------------------------------------------------------------
    router.delete('/:id/line-items/:liId', (0, requireAssignedMechanic_1.requireAssignedMechanic)(prisma), async (req, res) => {
        const workOrderId = req.params['id'];
        const lineItemId = req.params['liId'];
        const actorId = req.user.id;
        try {
            const updated = await (0, WorkOrderService_1.removeLineItem)(prisma, workOrderId, lineItemId, actorId);
            res.json(updated);
        }
        catch (err) {
            const error = err;
            res.status(error.statusCode ?? 500).json({ error: error.message });
        }
    });
    return router;
}
