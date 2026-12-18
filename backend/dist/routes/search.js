"use strict";
/**
 * Global search router — INC-11.
 *
 * GET /api/search?q=<query>
 *   Searches customers (by fullName or phone) and vehicles (by vin or licensePlate)
 *   in parallel. Both result sets exclude soft-deleted records.
 *   Returns 400 if q is missing or empty.
 *   Requires authentication (any role).
 *
 * Note: SQLite LIKE is case-insensitive for ASCII by default.
 *       `mode: 'insensitive'` is PostgreSQL-only and must NOT be used here.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.createSearchRouter = createSearchRouter;
const express_1 = require("express");
const CustomerService_1 = require("../services/CustomerService");
const VehicleService_1 = require("../services/VehicleService");
function createSearchRouter(prisma) {
    const router = (0, express_1.Router)();
    /**
     * GET /api/search?q=<query>
     * Response shape: { customers: Customer[], vehicles: Vehicle[] }
     */
    router.get('/', async (req, res) => {
        const q = req.query.q;
        if (typeof q !== 'string' || q.trim() === '') {
            res.status(400).json({
                error: 'Missing search query',
                details: 'q parameter is required and must be a non-empty string',
            });
            return;
        }
        try {
            const [customers, vehicles] = await Promise.all([
                CustomerService_1.CustomerService.search(prisma, q.trim()),
                VehicleService_1.VehicleService.search(prisma, q.trim()),
            ]);
            res.json({ customers, vehicles });
        }
        catch (err) {
            const error = err;
            res.status(error.statusCode ?? 500).json({ error: error.message });
        }
    });
    return router;
}
