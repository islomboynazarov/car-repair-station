"use strict";
/**
 * Payment routes — INC-10.
 *
 * Mounted at /api/work-orders/:id/payments so the router handles:
 *   POST  /  — record a payment (ADMIN, ADVISOR only)
 *   GET   /  — list payments for a work order (any authenticated role)
 *
 * Uses { mergeParams: true } so the `:id` from the parent mount path
 * (/api/work-orders/:id/payments) is accessible as req.params['id'].
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.createPaymentRouter = createPaymentRouter;
const express_1 = require("express");
const requireRole_1 = require("../middleware/requireRole");
const PaymentService_1 = require("../services/PaymentService");
function createPaymentRouter(prisma) {
    // mergeParams: true lets this router see `:id` defined in the parent mount path
    const router = (0, express_1.Router)({ mergeParams: true });
    // -------------------------------------------------------------------------
    // POST /
    // Record a payment; restricted to ADMIN and ADVISOR only.
    // -------------------------------------------------------------------------
    router.post('/', (0, requireRole_1.requireRole)('ADMIN', 'ADVISOR'), async (req, res) => {
        // req.params is typed as {} for a bare '/' route; id arrives via mergeParams
        const workOrderId = req.params['id'];
        const actorId = req.user.id;
        const { amount, method } = req.body;
        // Validate amount
        if (typeof amount !== 'number' || isNaN(amount) || amount <= 0) {
            res.status(400).json({
                error: 'amount must be a positive number',
                details: 'amount must be a number greater than 0',
            });
            return;
        }
        // Validate method
        if (typeof method !== 'string' || method.trim() === '') {
            res.status(400).json({
                error: 'method is required',
                details: 'method must be a non-empty string',
            });
            return;
        }
        try {
            const payment = await (0, PaymentService_1.recordPayment)(prisma, workOrderId, actorId, {
                amount: amount,
                method: method,
            });
            res.status(201).json(payment);
        }
        catch (err) {
            const error = err;
            res.status(error.statusCode ?? 500).json({ error: error.message });
        }
    });
    // -------------------------------------------------------------------------
    // GET /
    // List all payments for the work order; any authenticated role.
    // -------------------------------------------------------------------------
    router.get('/', async (req, res) => {
        // req.params is typed as {} for a bare '/' route; id arrives via mergeParams
        const workOrderId = req.params['id'];
        try {
            const payments = await (0, PaymentService_1.listPayments)(prisma, workOrderId);
            res.json(payments);
        }
        catch (err) {
            const error = err;
            res.status(error.statusCode ?? 500).json({ error: error.message });
        }
    });
    return router;
}
