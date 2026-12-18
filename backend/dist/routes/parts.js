"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createPartRouter = createPartRouter;
const express_1 = require("express");
const requireRole_1 = require("../middleware/requireRole");
const CatalogService_1 = require("../services/CatalogService");
/**
 * Creates and returns the parts router.
 *
 * Routes:
 *   GET    /             — list all parts (any authenticated role)
 *   POST   /             — create part (ADMIN or ADVISOR)
 *   PATCH  /:id          — update part (ADMIN or ADVISOR)
 *   DELETE /:id          — hard-delete part (ADMIN or ADVISOR)
 */
function createPartRouter(prisma) {
    const router = (0, express_1.Router)();
    // GET /api/parts — accessible to all authenticated roles
    router.get('/', async (_req, res) => {
        try {
            const parts = await (0, CatalogService_1.listParts)(prisma);
            res.json(parts);
        }
        catch {
            res.status(500).json({ error: 'Internal server error' });
        }
    });
    // POST /api/parts — ADMIN or ADVISOR only
    router.post('/', (0, requireRole_1.requireRole)('ADMIN', 'ADVISOR'), async (req, res) => {
        const { sku, name, purchasePrice, salePrice } = req.body;
        if (typeof sku !== 'string' || sku.trim() === '') {
            res.status(400).json({ error: 'sku is required', details: 'sku must be a non-empty string' });
            return;
        }
        if (typeof name !== 'string' || name.trim() === '') {
            res.status(400).json({ error: 'name is required', details: 'name must be a non-empty string' });
            return;
        }
        if (typeof purchasePrice !== 'number' || isNaN(purchasePrice) || purchasePrice < 0) {
            res.status(400).json({ error: 'purchasePrice is required', details: 'purchasePrice must be a non-negative number' });
            return;
        }
        if (typeof salePrice !== 'number' || isNaN(salePrice) || salePrice < 0) {
            res.status(400).json({ error: 'salePrice is required', details: 'salePrice must be a non-negative number' });
            return;
        }
        try {
            const part = await (0, CatalogService_1.createPart)(prisma, {
                sku: sku.trim(),
                name: name.trim(),
                purchasePrice,
                salePrice,
            });
            res.status(201).json(part);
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
    // PATCH /api/parts/:id — ADMIN or ADVISOR only
    router.patch('/:id', (0, requireRole_1.requireRole)('ADMIN', 'ADVISOR'), async (req, res) => {
        const id = req.params['id'];
        const { sku, name, purchasePrice, salePrice } = req.body;
        const updateData = {};
        if (sku !== undefined) {
            if (typeof sku !== 'string' || sku.trim() === '') {
                res.status(400).json({ error: 'sku must be a non-empty string' });
                return;
            }
            updateData.sku = sku.trim();
        }
        if (name !== undefined) {
            if (typeof name !== 'string' || name.trim() === '') {
                res.status(400).json({ error: 'name must be a non-empty string' });
                return;
            }
            updateData.name = name.trim();
        }
        if (purchasePrice !== undefined) {
            if (typeof purchasePrice !== 'number' || isNaN(purchasePrice) || purchasePrice < 0) {
                res.status(400).json({ error: 'purchasePrice must be a non-negative number' });
                return;
            }
            updateData.purchasePrice = purchasePrice;
        }
        if (salePrice !== undefined) {
            if (typeof salePrice !== 'number' || isNaN(salePrice) || salePrice < 0) {
                res.status(400).json({ error: 'salePrice must be a non-negative number' });
                return;
            }
            updateData.salePrice = salePrice;
        }
        try {
            const part = await (0, CatalogService_1.updatePart)(prisma, id, updateData);
            res.json(part);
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
    // DELETE /api/parts/:id — ADMIN or ADVISOR only (hard-delete)
    router.delete('/:id', (0, requireRole_1.requireRole)('ADMIN', 'ADVISOR'), async (req, res) => {
        const id = req.params['id'];
        try {
            await (0, CatalogService_1.deletePart)(prisma, id);
            res.json({ message: 'Part deleted successfully' });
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
