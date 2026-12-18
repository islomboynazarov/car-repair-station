"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createVehicleRouter = createVehicleRouter;
const express_1 = require("express");
const VehicleService_1 = require("../services/VehicleService");
const requireRole_1 = require("../middleware/requireRole");
/**
 * Creates and returns the vehicles router.
 * All routes require authentication (enforced by the caller in index.ts).
 * Write operations (POST, PATCH, DELETE) are restricted to ADMIN and ADVISOR roles.
 */
function createVehicleRouter(prisma) {
    const router = (0, express_1.Router)();
    /**
     * GET /api/vehicles/search?q=<query>
     * Search vehicles by VIN or licensePlate.
     * Must be declared before /:id to avoid "search" being treated as an ID.
     */
    router.get('/search', async (req, res) => {
        const q = req.query.q;
        if (typeof q !== 'string' || q.trim() === '') {
            res.status(400).json({ error: 'Missing search query', details: 'q parameter is required and must be a non-empty string' });
            return;
        }
        try {
            const vehicles = await VehicleService_1.VehicleService.search(prisma, q.trim());
            res.json(vehicles);
        }
        catch (err) {
            const error = err;
            res.status(error.statusCode ?? 500).json({ error: error.message });
        }
    });
    /**
     * GET /api/vehicles
     * Returns all non-soft-deleted vehicles.
     */
    router.get('/', async (_req, res) => {
        try {
            const vehicles = await VehicleService_1.VehicleService.findAll(prisma);
            res.json(vehicles);
        }
        catch (err) {
            const error = err;
            res.status(error.statusCode ?? 500).json({ error: error.message });
        }
    });
    /**
     * GET /api/vehicles/:id/history
     * Returns all work orders for the vehicle in descending intakeDate order,
     * each with its line items (including related service/part) and payments.
     * Returns 404 if the vehicle is not found or is soft-deleted.
     * Must be declared before /:id to avoid route shadowing.
     */
    router.get('/:id/history', async (req, res) => {
        try {
            const vehicleId = req.params['id'];
            // Verify the vehicle exists and is not soft-deleted
            const vehicle = await prisma.vehicle.findFirst({
                where: { id: vehicleId, deletedAt: null },
            });
            if (!vehicle) {
                res.status(404).json({ error: 'Vehicle not found' });
                return;
            }
            // Return work orders for this vehicle ordered by intakeDate descending,
            // each with its line items (including service/part details) and payments.
            const workOrders = await prisma.workOrder.findMany({
                where: { vehicleId },
                orderBy: { intakeDate: 'desc' },
                include: {
                    lineItems: {
                        include: {
                            service: true,
                            part: true,
                        },
                    },
                    payments: true,
                },
            });
            res.json(workOrders);
        }
        catch (err) {
            const error = err;
            res.status(error.statusCode ?? 500).json({ error: error.message });
        }
    });
    /**
     * GET /api/vehicles/:id
     * Returns a single vehicle by ID.
     */
    router.get('/:id', async (req, res) => {
        try {
            const vehicle = await VehicleService_1.VehicleService.findById(prisma, req.params.id);
            res.json(vehicle);
        }
        catch (err) {
            const error = err;
            res.status(error.statusCode ?? 500).json({ error: error.message });
        }
    });
    /**
     * POST /api/vehicles
     * Creates a new vehicle.
     * Requires ADMIN or ADVISOR role.
     */
    router.post('/', (0, requireRole_1.requireRole)('ADMIN', 'ADVISOR'), async (req, res) => {
        const { customerId, make, model, year, vin, licensePlate, mileage, color, photoUrl } = req.body;
        // Required field validation
        if (typeof customerId !== 'string' || customerId.trim() === '') {
            res.status(400).json({ error: 'customerId is required', details: 'customerId must be a non-empty string' });
            return;
        }
        if (typeof make !== 'string' || make.trim() === '') {
            res.status(400).json({ error: 'make is required', details: 'make must be a non-empty string' });
            return;
        }
        if (typeof model !== 'string' || model.trim() === '') {
            res.status(400).json({ error: 'model is required', details: 'model must be a non-empty string' });
            return;
        }
        if (typeof year !== 'number' || !Number.isInteger(year) || year < 1886 || year > 2100) {
            res.status(400).json({ error: 'year is required', details: 'year must be a valid integer year' });
            return;
        }
        if (typeof vin !== 'string' || vin.trim() === '') {
            res.status(400).json({ error: 'vin is required', details: 'vin must be a non-empty string' });
            return;
        }
        if (typeof licensePlate !== 'string' || licensePlate.trim() === '') {
            res.status(400).json({ error: 'licensePlate is required', details: 'licensePlate must be a non-empty string' });
            return;
        }
        if (typeof mileage !== 'number' || !Number.isInteger(mileage) || mileage < 0) {
            res.status(400).json({ error: 'mileage is required', details: 'mileage must be a non-negative integer' });
            return;
        }
        if (typeof color !== 'string' || color.trim() === '') {
            res.status(400).json({ error: 'color is required', details: 'color must be a non-empty string' });
            return;
        }
        if (photoUrl !== undefined && photoUrl !== null && typeof photoUrl !== 'string') {
            res.status(400).json({ error: 'Invalid field', details: 'photoUrl must be a string or null' });
            return;
        }
        try {
            const vehicle = await VehicleService_1.VehicleService.create(prisma, {
                customerId: customerId.trim(),
                make: make.trim(),
                model: model.trim(),
                year,
                vin: vin.trim(),
                licensePlate: licensePlate.trim(),
                mileage,
                color: color.trim(),
                photoUrl: typeof photoUrl === 'string' ? photoUrl.trim() : undefined,
            });
            res.status(201).json(vehicle);
        }
        catch (err) {
            const error = err;
            res.status(error.statusCode ?? 500).json({ error: error.message });
        }
    });
    /**
     * PATCH /api/vehicles/:id
     * Updates editable fields of a vehicle.
     * Requires ADMIN or ADVISOR role.
     */
    router.patch('/:id', (0, requireRole_1.requireRole)('ADMIN', 'ADVISOR'), async (req, res) => {
        const { make, model, year, vin, licensePlate, mileage, color, photoUrl } = req.body;
        if (make === undefined && model === undefined && year === undefined &&
            vin === undefined && licensePlate === undefined && mileage === undefined &&
            color === undefined && photoUrl === undefined) {
            res.status(400).json({ error: 'No fields to update', details: 'Provide at least one editable field' });
            return;
        }
        if (make !== undefined && (typeof make !== 'string' || make.trim() === '')) {
            res.status(400).json({ error: 'Invalid field', details: 'make must be a non-empty string' });
            return;
        }
        if (model !== undefined && (typeof model !== 'string' || model.trim() === '')) {
            res.status(400).json({ error: 'Invalid field', details: 'model must be a non-empty string' });
            return;
        }
        if (year !== undefined && (typeof year !== 'number' || !Number.isInteger(year) || year < 1886 || year > 2100)) {
            res.status(400).json({ error: 'Invalid field', details: 'year must be a valid integer year' });
            return;
        }
        if (vin !== undefined && (typeof vin !== 'string' || vin.trim() === '')) {
            res.status(400).json({ error: 'Invalid field', details: 'vin must be a non-empty string' });
            return;
        }
        if (licensePlate !== undefined && (typeof licensePlate !== 'string' || licensePlate.trim() === '')) {
            res.status(400).json({ error: 'Invalid field', details: 'licensePlate must be a non-empty string' });
            return;
        }
        if (mileage !== undefined && (typeof mileage !== 'number' || !Number.isInteger(mileage) || mileage < 0)) {
            res.status(400).json({ error: 'Invalid field', details: 'mileage must be a non-negative integer' });
            return;
        }
        if (color !== undefined && (typeof color !== 'string' || color.trim() === '')) {
            res.status(400).json({ error: 'Invalid field', details: 'color must be a non-empty string' });
            return;
        }
        if (photoUrl !== undefined && photoUrl !== null && typeof photoUrl !== 'string') {
            res.status(400).json({ error: 'Invalid field', details: 'photoUrl must be a string or null' });
            return;
        }
        try {
            const updated = await VehicleService_1.VehicleService.update(prisma, req.params['id'], {
                ...(make !== undefined && { make: make.trim() }),
                ...(model !== undefined && { model: model.trim() }),
                ...(year !== undefined && { year: year }),
                ...(vin !== undefined && { vin: vin.trim() }),
                ...(licensePlate !== undefined && { licensePlate: licensePlate.trim() }),
                ...(mileage !== undefined && { mileage: mileage }),
                ...(color !== undefined && { color: color.trim() }),
                ...(photoUrl !== undefined && { photoUrl: photoUrl === null ? null : photoUrl.trim() }),
            });
            res.json(updated);
        }
        catch (err) {
            const error = err;
            res.status(error.statusCode ?? 500).json({ error: error.message });
        }
    });
    /**
     * DELETE /api/vehicles/:id
     * Soft-deletes a vehicle (sets deletedAt). Never hard-deletes.
     * Requires ADMIN or ADVISOR role.
     */
    router.delete('/:id', (0, requireRole_1.requireRole)('ADMIN', 'ADVISOR'), async (req, res) => {
        try {
            const vehicle = await VehicleService_1.VehicleService.softDelete(prisma, req.params['id']);
            res.json({ message: 'Vehicle deleted', vehicle });
        }
        catch (err) {
            const error = err;
            res.status(error.statusCode ?? 500).json({ error: error.message });
        }
    });
    return router;
}
