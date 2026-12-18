"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createServiceRouter = createServiceRouter;
const express_1 = require("express");
const requireRole_1 = require("../middleware/requireRole");
const CatalogService_1 = require("../services/CatalogService");
/**
 * Creates and returns the services router.
 *
 * Routes:
 *   GET    /             — list all services (any authenticated role)
 *   POST   /             — create service (ADMIN or ADVISOR)
 *   PATCH  /:id          — update service (ADMIN or ADVISOR)
 *   DELETE /:id          — hard-delete service (ADMIN or ADVISOR)
 */
function createServiceRouter(prisma) {
    const router = (0, express_1.Router)();
    // GET /api/services — accessible to all authenticated roles
    router.get('/', async (_req, res) => {
        try {
            const services = await (0, CatalogService_1.listServices)(prisma);
            res.json(services);
        }
        catch {
            res.status(500).json({ error: 'Internal server error' });
        }
    });
    // POST /api/services — ADMIN or ADVISOR only
    router.post('/', (0, requireRole_1.requireRole)('ADMIN', 'ADVISOR'), async (req, res) => {
        const { code, name, standardHours, price } = req.body;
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
            const service = await (0, CatalogService_1.createService)(prisma, {
                code: code.trim(),
                name: name.trim(),
                standardHours,
                price,
            });
            res.status(201).json(service);
        }
        catch (err) {
            const error = err;
            if (error.statusCode === 409) {
                res.status(409).json({ error: error.message });
                return;
            }
            res.status(500).json({ error: 'Internal server error' });
        }
    });
    // PATCH /api/services/:id — ADMIN or ADVISOR only
    router.patch('/:id', (0, requireRole_1.requireRole)('ADMIN', 'ADVISOR'), async (req, res) => {
        const id = req.params['id'];
        const { name, price, standardHours } = req.body;
        const updateData = {};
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
            const service = await (0, CatalogService_1.updateService)(prisma, id, updateData);
            res.json(service);
        }
        catch (err) {
            const error = err;
            if (error.statusCode === 404) {
                res.status(404).json({ error: error.message });
                return;
            }
            res.status(500).json({ error: 'Internal server error' });
        }
    });
    // DELETE /api/services/:id — ADMIN or ADVISOR only (hard-delete)
    router.delete('/:id', (0, requireRole_1.requireRole)('ADMIN', 'ADVISOR'), async (req, res) => {
        const id = req.params['id'];
        try {
            await (0, CatalogService_1.deleteService)(prisma, id);
            res.json({ message: 'Service deleted successfully' });
        }
        catch (err) {
            const error = err;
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
