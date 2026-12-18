"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createCustomerRouter = createCustomerRouter;
const express_1 = require("express");
const CustomerService_1 = require("../services/CustomerService");
const requireRole_1 = require("../middleware/requireRole");
/**
 * Creates and returns the customers router.
 * All routes require authentication (enforced by the caller in index.ts).
 * Write operations (POST, PATCH, DELETE) are restricted to ADMIN and ADVISOR roles.
 */
function createCustomerRouter(prisma) {
    const router = (0, express_1.Router)();
    /**
     * GET /api/customers/search?q=<query>
     * Search customers by fullName or phone.
     * Must be declared before /:id to avoid "search" being treated as an ID.
     */
    router.get('/search', async (req, res) => {
        const q = req.query.q;
        if (typeof q !== 'string' || q.trim() === '') {
            res.status(400).json({ error: 'Missing search query', details: 'q parameter is required and must be a non-empty string' });
            return;
        }
        try {
            const customers = await CustomerService_1.CustomerService.search(prisma, q.trim());
            res.json(customers);
        }
        catch (err) {
            const error = err;
            res.status(error.statusCode ?? 500).json({ error: error.message });
        }
    });
    /**
     * GET /api/customers
     * Returns all non-soft-deleted customers.
     */
    router.get('/', async (_req, res) => {
        try {
            const customers = await CustomerService_1.CustomerService.findAll(prisma);
            res.json(customers);
        }
        catch (err) {
            const error = err;
            res.status(error.statusCode ?? 500).json({ error: error.message });
        }
    });
    /**
     * GET /api/customers/:id
     * Returns a single customer with their non-soft-deleted vehicles.
     */
    router.get('/:id', async (req, res) => {
        try {
            const customer = await CustomerService_1.CustomerService.findById(prisma, req.params.id);
            res.json(customer);
        }
        catch (err) {
            const error = err;
            res.status(error.statusCode ?? 500).json({ error: error.message });
        }
    });
    /**
     * POST /api/customers
     * Creates a new customer.
     * Requires ADMIN or ADVISOR role.
     */
    router.post('/', (0, requireRole_1.requireRole)('ADMIN', 'ADVISOR'), async (req, res) => {
        const { fullName, phone, email } = req.body;
        if (typeof fullName !== 'string' || fullName.trim() === '') {
            res.status(400).json({ error: 'fullName is required', details: 'fullName must be a non-empty string' });
            return;
        }
        if (typeof phone !== 'string' || phone.trim() === '') {
            res.status(400).json({ error: 'phone is required', details: 'phone must be a non-empty string' });
            return;
        }
        if (email !== undefined && email !== null && typeof email !== 'string') {
            res.status(400).json({ error: 'Invalid field', details: 'email must be a string or null' });
            return;
        }
        try {
            const customer = await CustomerService_1.CustomerService.create(prisma, {
                fullName: fullName.trim(),
                phone: phone.trim(),
                email: typeof email === 'string' ? email.trim() : undefined,
            });
            res.status(201).json(customer);
        }
        catch (err) {
            const error = err;
            res.status(error.statusCode ?? 500).json({ error: error.message });
        }
    });
    /**
     * PATCH /api/customers/:id
     * Updates allowed fields (fullName, phone, email).
     * Requires ADMIN or ADVISOR role.
     */
    router.patch('/:id', (0, requireRole_1.requireRole)('ADMIN', 'ADVISOR'), async (req, res) => {
        const { fullName, phone, email } = req.body;
        // Validate that at least one field is provided
        if (fullName === undefined && phone === undefined && email === undefined) {
            res.status(400).json({ error: 'No fields to update', details: 'Provide at least one of: fullName, phone, email' });
            return;
        }
        if (fullName !== undefined && (typeof fullName !== 'string' || fullName.trim() === '')) {
            res.status(400).json({ error: 'Invalid field', details: 'fullName must be a non-empty string' });
            return;
        }
        if (phone !== undefined && (typeof phone !== 'string' || phone.trim() === '')) {
            res.status(400).json({ error: 'Invalid field', details: 'phone must be a non-empty string' });
            return;
        }
        if (email !== undefined && email !== null && typeof email !== 'string') {
            res.status(400).json({ error: 'Invalid field', details: 'email must be a string or null' });
            return;
        }
        try {
            const updated = await CustomerService_1.CustomerService.update(prisma, req.params['id'], {
                ...(fullName !== undefined && { fullName: fullName.trim() }),
                ...(phone !== undefined && { phone: phone.trim() }),
                ...(email !== undefined && { email: email === null ? null : email.trim() }),
            });
            res.json(updated);
        }
        catch (err) {
            const error = err;
            res.status(error.statusCode ?? 500).json({ error: error.message });
        }
    });
    /**
     * DELETE /api/customers/:id
     * Soft-deletes a customer (sets deletedAt). Never hard-deletes.
     * Requires ADMIN or ADVISOR role.
     */
    router.delete('/:id', (0, requireRole_1.requireRole)('ADMIN', 'ADVISOR'), async (req, res) => {
        try {
            const customer = await CustomerService_1.CustomerService.softDelete(prisma, req.params['id']);
            res.json({ message: 'Customer deleted', customer });
        }
        catch (err) {
            const error = err;
            res.status(error.statusCode ?? 500).json({ error: error.message });
        }
    });
    return router;
}
