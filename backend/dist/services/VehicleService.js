"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.VehicleService = void 0;
const httpError_1 = require("../utils/httpError");
/**
 * Service layer for Vehicle CRUD operations.
 * Enforces soft-delete: Vehicle records are NEVER hard-deleted.
 */
exports.VehicleService = {
    /**
     * Create a new vehicle.
     * Validates that the customerId references an active (non-soft-deleted) customer.
     * Throws 409 if the VIN is already in use.
     */
    async create(prisma, data) {
        // Validate customer exists and is not soft-deleted
        const customer = await prisma.customer.findFirst({
            where: { id: data.customerId, deletedAt: null },
        });
        if (!customer) {
            throw (0, httpError_1.httpError)('Customer not found', 404);
        }
        // Check for duplicate VIN
        const existingVin = await prisma.vehicle.findFirst({
            where: { vin: data.vin },
        });
        if (existingVin) {
            throw (0, httpError_1.httpError)('A vehicle with this VIN already exists', 409);
        }
        return prisma.vehicle.create({
            data: {
                customerId: data.customerId,
                make: data.make,
                model: data.model,
                year: data.year,
                vin: data.vin,
                licensePlate: data.licensePlate,
                mileage: data.mileage,
                color: data.color,
                photoUrl: data.photoUrl ?? null,
            },
        });
    },
    /**
     * Return all non-soft-deleted vehicles.
     */
    async findAll(prisma) {
        return prisma.vehicle.findMany({
            where: { deletedAt: null },
            orderBy: { id: 'asc' },
        });
    },
    /**
     * Return a single vehicle by ID.
     * Throws 404 if the vehicle is not found or is soft-deleted.
     */
    async findById(prisma, id) {
        const vehicle = await prisma.vehicle.findFirst({
            where: { id, deletedAt: null },
        });
        if (!vehicle) {
            throw (0, httpError_1.httpError)('Vehicle not found', 404);
        }
        return vehicle;
    },
    /**
     * Update editable fields of a vehicle.
     * Returns the updated vehicle record.
     */
    async update(prisma, id, data) {
        const vehicle = await prisma.vehicle.findFirst({
            where: { id, deletedAt: null },
        });
        if (!vehicle) {
            throw (0, httpError_1.httpError)('Vehicle not found', 404);
        }
        // If VIN is being updated, check for conflicts
        if (data.vin && data.vin !== vehicle.vin) {
            const conflicting = await prisma.vehicle.findFirst({
                where: { vin: data.vin },
            });
            if (conflicting) {
                throw (0, httpError_1.httpError)('A vehicle with this VIN already exists', 409);
            }
        }
        return prisma.vehicle.update({
            where: { id },
            data: {
                ...(data.make !== undefined && { make: data.make }),
                ...(data.model !== undefined && { model: data.model }),
                ...(data.year !== undefined && { year: data.year }),
                ...(data.vin !== undefined && { vin: data.vin }),
                ...(data.licensePlate !== undefined && { licensePlate: data.licensePlate }),
                ...(data.mileage !== undefined && { mileage: data.mileage }),
                ...(data.color !== undefined && { color: data.color }),
                ...(data.photoUrl !== undefined && { photoUrl: data.photoUrl }),
            },
        });
    },
    /**
     * Soft-delete a vehicle by setting deletedAt to the current timestamp.
     * Never performs a hard delete.
     */
    async softDelete(prisma, id) {
        const vehicle = await prisma.vehicle.findFirst({
            where: { id, deletedAt: null },
        });
        if (!vehicle) {
            throw (0, httpError_1.httpError)('Vehicle not found', 404);
        }
        return prisma.vehicle.update({
            where: { id },
            data: { deletedAt: new Date() },
        });
    },
    /**
     * Search vehicles by VIN (contains) or licensePlate (contains).
     * SQLite LIKE is case-insensitive for ASCII by default.
     * Excludes soft-deleted records.
     */
    async search(prisma, q) {
        return prisma.vehicle.findMany({
            where: {
                deletedAt: null,
                OR: [
                    { vin: { contains: q } },
                    { licensePlate: { contains: q } },
                ],
            },
        });
    },
};
