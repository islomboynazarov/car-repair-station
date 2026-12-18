"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CustomerService = void 0;
const httpError_1 = require("../utils/httpError");
/**
 * Service layer for Customer CRUD operations.
 * Enforces soft-delete: Customer records are NEVER hard-deleted.
 */
exports.CustomerService = {
    /**
     * Create a new customer.
     * Throws a 409-style conflict error if the phone number is already in use.
     */
    async create(prisma, data) {
        const existing = await prisma.customer.findFirst({
            where: { phone: data.phone, deletedAt: null },
        });
        if (existing) {
            throw (0, httpError_1.httpError)('A customer with this phone number already exists', 409);
        }
        // Also check soft-deleted records to avoid unique constraint violation on phone
        const existingAny = await prisma.customer.findFirst({
            where: { phone: data.phone },
        });
        if (existingAny) {
            throw (0, httpError_1.httpError)('A customer with this phone number already exists', 409);
        }
        return prisma.customer.create({
            data: {
                fullName: data.fullName,
                phone: data.phone,
                email: data.email ?? null,
            },
        });
    },
    /**
     * Return all non-soft-deleted customers, including their non-soft-deleted vehicles.
     */
    async findAll(prisma) {
        return prisma.customer.findMany({
            where: { deletedAt: null },
            orderBy: { createdAt: 'desc' },
            include: { vehicles: { where: { deletedAt: null } } },
        });
    },
    /**
     * Return a single customer with their non-soft-deleted vehicles.
     * Throws 404 if the customer is not found or is soft-deleted.
     */
    async findById(prisma, id) {
        const customer = await prisma.customer.findFirst({
            where: { id, deletedAt: null },
            include: {
                vehicles: {
                    where: { deletedAt: null },
                },
            },
        });
        if (!customer) {
            throw (0, httpError_1.httpError)('Customer not found', 404);
        }
        return customer;
    },
    /**
     * Update allowed fields (fullName, phone, email).
     * Returns the updated customer record.
     */
    async update(prisma, id, data) {
        // Verify the customer exists and is not soft-deleted
        const customer = await prisma.customer.findFirst({
            where: { id, deletedAt: null },
        });
        if (!customer) {
            throw (0, httpError_1.httpError)('Customer not found', 404);
        }
        // If phone is being updated, check for conflicts
        if (data.phone && data.phone !== customer.phone) {
            const conflicting = await prisma.customer.findFirst({
                where: { phone: data.phone },
            });
            if (conflicting) {
                throw (0, httpError_1.httpError)('A customer with this phone number already exists', 409);
            }
        }
        return prisma.customer.update({
            where: { id },
            data: {
                ...(data.fullName !== undefined && { fullName: data.fullName }),
                ...(data.phone !== undefined && { phone: data.phone }),
                ...(data.email !== undefined && { email: data.email }),
            },
        });
    },
    /**
     * Soft-delete a customer by setting deletedAt to the current timestamp.
     * Never performs a hard delete.
     */
    async softDelete(prisma, id) {
        const customer = await prisma.customer.findFirst({
            where: { id, deletedAt: null },
        });
        if (!customer) {
            throw (0, httpError_1.httpError)('Customer not found', 404);
        }
        return prisma.customer.update({
            where: { id },
            data: { deletedAt: new Date() },
        });
    },
    /**
     * Search customers by fullName (contains, case-insensitive) or phone (contains).
     * Excludes soft-deleted records.
     */
    async search(prisma, q) {
        // SQLite's LIKE operator is case-insensitive for ASCII by default;
        // `mode: 'insensitive'` is PostgreSQL-only and must not be used here.
        return prisma.customer.findMany({
            where: {
                deletedAt: null,
                OR: [
                    { fullName: { contains: q } },
                    { phone: { contains: q } },
                ],
            },
            orderBy: { createdAt: 'desc' },
        });
    },
};
