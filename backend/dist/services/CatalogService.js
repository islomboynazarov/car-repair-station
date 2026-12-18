"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createService = createService;
exports.listServices = listServices;
exports.updateService = updateService;
exports.deleteService = deleteService;
exports.createPart = createPart;
exports.listParts = listParts;
exports.updatePart = updatePart;
exports.deletePart = deletePart;
exports.createEmployee = createEmployee;
exports.listEmployees = listEmployees;
exports.updateEmployee = updateEmployee;
const client_1 = require("@prisma/client");
const password_1 = require("../utils/password");
/**
 * Creates a new Service entry.
 * Throws a 409-eligible error if `code` already exists.
 */
async function createService(prisma, data) {
    try {
        return await prisma.service.create({ data });
    }
    catch (err) {
        if (err instanceof client_1.Prisma.PrismaClientKnownRequestError &&
            err.code === 'P2002') {
            const conflict = new Error(`Service with code '${data.code}' already exists`);
            conflict.statusCode = 409;
            throw conflict;
        }
        throw err;
    }
}
/** Returns all services. */
async function listServices(prisma) {
    return prisma.service.findMany({ orderBy: { name: 'asc' } });
}
/**
 * Updates allowed fields of a Service.
 * Returns the updated service or throws a 404-eligible error if not found.
 */
async function updateService(prisma, id, data) {
    try {
        return await prisma.service.update({ where: { id }, data });
    }
    catch (err) {
        if (err instanceof client_1.Prisma.PrismaClientKnownRequestError &&
            err.code === 'P2025') {
            const notFound = new Error(`Service '${id}' not found`);
            notFound.statusCode = 404;
            throw notFound;
        }
        throw err;
    }
}
/**
 * Hard-deletes a Service.
 * Throws a 409-eligible error if the service is referenced by existing LineItems.
 * Throws a 404-eligible error if the service does not exist.
 */
async function deleteService(prisma, id) {
    // Check existence first
    const existing = await prisma.service.findUnique({ where: { id } });
    if (!existing) {
        const notFound = new Error(`Service '${id}' not found`);
        notFound.statusCode = 404;
        throw notFound;
    }
    try {
        return await prisma.service.delete({ where: { id } });
    }
    catch (err) {
        if (err instanceof client_1.Prisma.PrismaClientKnownRequestError &&
            err.code === 'P2003') {
            const conflict = new Error(`Service '${id}' is referenced by existing line items`);
            conflict.statusCode = 409;
            throw conflict;
        }
        throw err;
    }
}
/**
 * Creates a new Part entry.
 * Throws a 409-eligible error if `sku` already exists.
 */
async function createPart(prisma, data) {
    try {
        return await prisma.part.create({ data });
    }
    catch (err) {
        if (err instanceof client_1.Prisma.PrismaClientKnownRequestError &&
            err.code === 'P2002') {
            const conflict = new Error(`Part with SKU '${data.sku}' already exists`);
            conflict.statusCode = 409;
            throw conflict;
        }
        throw err;
    }
}
/** Returns all parts. */
async function listParts(prisma) {
    return prisma.part.findMany({ orderBy: { name: 'asc' } });
}
/**
 * Updates allowed fields of a Part.
 * Throws a 404-eligible error if not found.
 * Throws a 409-eligible error if the new sku conflicts.
 */
async function updatePart(prisma, id, data) {
    try {
        return await prisma.part.update({ where: { id }, data });
    }
    catch (err) {
        if (err instanceof client_1.Prisma.PrismaClientKnownRequestError) {
            if (err.code === 'P2025') {
                const notFound = new Error(`Part '${id}' not found`);
                notFound.statusCode = 404;
                throw notFound;
            }
            if (err.code === 'P2002') {
                const conflict = new Error(`Part with SKU '${data.sku}' already exists`);
                conflict.statusCode = 409;
                throw conflict;
            }
        }
        throw err;
    }
}
/**
 * Hard-deletes a Part.
 * Throws a 409-eligible error if the part is referenced by existing LineItems.
 * Throws a 404-eligible error if not found.
 */
async function deletePart(prisma, id) {
    const existing = await prisma.part.findUnique({ where: { id } });
    if (!existing) {
        const notFound = new Error(`Part '${id}' not found`);
        notFound.statusCode = 404;
        throw notFound;
    }
    try {
        return await prisma.part.delete({ where: { id } });
    }
    catch (err) {
        if (err instanceof client_1.Prisma.PrismaClientKnownRequestError &&
            err.code === 'P2003') {
            const conflict = new Error(`Part '${id}' is referenced by existing line items`);
            conflict.statusCode = 409;
            throw conflict;
        }
        throw err;
    }
}
/**
 * Creates a new Employee, hashing the provided plain-text password.
 * Never returns the passwordHash in the result.
 */
async function createEmployee(prisma, data) {
    const { password, ...rest } = data;
    const passwordHash = await (0, password_1.hashPassword)(password);
    const employee = await prisma.employee.create({
        data: { ...rest, passwordHash },
    });
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { passwordHash: _hash, ...safeEmployee } = employee;
    return safeEmployee;
}
/**
 * Returns all employees, omitting passwordHash from every record.
 */
async function listEmployees(prisma) {
    const employees = await prisma.employee.findMany({ orderBy: { fullName: 'asc' } });
    return employees.map(({ passwordHash: _hash, ...rest }) => rest);
}
/**
 * Updates non-sensitive fields of an Employee.
 * Throws a 404-eligible error if not found.
 */
async function updateEmployee(prisma, id, data) {
    try {
        const employee = await prisma.employee.update({ where: { id }, data });
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { passwordHash: _hash, ...safeEmployee } = employee;
        return safeEmployee;
    }
    catch (err) {
        if (err instanceof client_1.Prisma.PrismaClientKnownRequestError &&
            err.code === 'P2025') {
            const notFound = new Error(`Employee '${id}' not found`);
            notFound.statusCode = 404;
            throw notFound;
        }
        throw err;
    }
}
