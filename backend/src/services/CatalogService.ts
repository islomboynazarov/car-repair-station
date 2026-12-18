import { PrismaClient, Prisma } from '@prisma/client';
import { hashPassword } from '../utils/password';

// ---------------------------------------------------------------------------
// Service catalog operations
// ---------------------------------------------------------------------------

export interface CreateServiceData {
  code: string;
  name: string;
  standardHours: number;
  price: number;
}

export interface UpdateServiceData {
  name?: string;
  price?: number;
  standardHours?: number;
}

/**
 * Creates a new Service entry.
 * Throws a 409-eligible error if `code` already exists.
 */
export async function createService(prisma: PrismaClient, data: CreateServiceData) {
  try {
    return await prisma.service.create({ data });
  } catch (err) {
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === 'P2002'
    ) {
      const conflict = new Error(`Service with code '${data.code}' already exists`);
      (conflict as Error & { statusCode: number }).statusCode = 409;
      throw conflict;
    }
    throw err;
  }
}

/** Returns all services. */
export async function listServices(prisma: PrismaClient) {
  return prisma.service.findMany({ orderBy: { name: 'asc' } });
}

/**
 * Updates allowed fields of a Service.
 * Returns the updated service or throws a 404-eligible error if not found.
 */
export async function updateService(
  prisma: PrismaClient,
  id: string,
  data: UpdateServiceData
) {
  try {
    return await prisma.service.update({ where: { id }, data });
  } catch (err) {
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === 'P2025'
    ) {
      const notFound = new Error(`Service '${id}' not found`);
      (notFound as Error & { statusCode: number }).statusCode = 404;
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
export async function deleteService(prisma: PrismaClient, id: string) {
  // Check existence first
  const existing = await prisma.service.findUnique({ where: { id } });
  if (!existing) {
    const notFound = new Error(`Service '${id}' not found`);
    (notFound as Error & { statusCode: number }).statusCode = 404;
    throw notFound;
  }

  try {
    return await prisma.service.delete({ where: { id } });
  } catch (err) {
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === 'P2003'
    ) {
      const conflict = new Error(`Service '${id}' is referenced by existing line items`);
      (conflict as Error & { statusCode: number }).statusCode = 409;
      throw conflict;
    }
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Part catalog operations
// ---------------------------------------------------------------------------

export interface CreatePartData {
  sku: string;
  name: string;
  purchasePrice: number;
  salePrice: number;
}

export interface UpdatePartData {
  name?: string;
  purchasePrice?: number;
  salePrice?: number;
  sku?: string;
}

/**
 * Creates a new Part entry.
 * Throws a 409-eligible error if `sku` already exists.
 */
export async function createPart(prisma: PrismaClient, data: CreatePartData) {
  try {
    return await prisma.part.create({ data });
  } catch (err) {
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === 'P2002'
    ) {
      const conflict = new Error(`Part with SKU '${data.sku}' already exists`);
      (conflict as Error & { statusCode: number }).statusCode = 409;
      throw conflict;
    }
    throw err;
  }
}

/** Returns all parts. */
export async function listParts(prisma: PrismaClient) {
  return prisma.part.findMany({ orderBy: { name: 'asc' } });
}

/**
 * Updates allowed fields of a Part.
 * Throws a 404-eligible error if not found.
 * Throws a 409-eligible error if the new sku conflicts.
 */
export async function updatePart(
  prisma: PrismaClient,
  id: string,
  data: UpdatePartData
) {
  try {
    return await prisma.part.update({ where: { id }, data });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError) {
      if (err.code === 'P2025') {
        const notFound = new Error(`Part '${id}' not found`);
        (notFound as Error & { statusCode: number }).statusCode = 404;
        throw notFound;
      }
      if (err.code === 'P2002') {
        const conflict = new Error(`Part with SKU '${data.sku}' already exists`);
        (conflict as Error & { statusCode: number }).statusCode = 409;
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
export async function deletePart(prisma: PrismaClient, id: string) {
  const existing = await prisma.part.findUnique({ where: { id } });
  if (!existing) {
    const notFound = new Error(`Part '${id}' not found`);
    (notFound as Error & { statusCode: number }).statusCode = 404;
    throw notFound;
  }

  try {
    return await prisma.part.delete({ where: { id } });
  } catch (err) {
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === 'P2003'
    ) {
      const conflict = new Error(`Part '${id}' is referenced by existing line items`);
      (conflict as Error & { statusCode: number }).statusCode = 409;
      throw conflict;
    }
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Employee operations
// ---------------------------------------------------------------------------

export interface CreateEmployeeData {
  fullName: string;
  role: 'ADMIN' | 'ADVISOR' | 'MECHANIC';
  hourlyRate: number;
  specialization?: string;
  password: string;
}

export interface UpdateEmployeeData {
  fullName?: string;
  role?: 'ADMIN' | 'ADVISOR' | 'MECHANIC';
  hourlyRate?: number;
  specialization?: string;
}

/**
 * Creates a new Employee, hashing the provided plain-text password.
 * Never returns the passwordHash in the result.
 */
export async function createEmployee(prisma: PrismaClient, data: CreateEmployeeData) {
  const { password, ...rest } = data;
  const passwordHash = await hashPassword(password);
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
export async function listEmployees(prisma: PrismaClient) {
  const employees = await prisma.employee.findMany({ orderBy: { fullName: 'asc' } });
  return employees.map(({ passwordHash: _hash, ...rest }) => rest);
}

/**
 * Updates non-sensitive fields of an Employee.
 * Throws a 404-eligible error if not found.
 */
export async function updateEmployee(
  prisma: PrismaClient,
  id: string,
  data: UpdateEmployeeData
) {
  try {
    const employee = await prisma.employee.update({ where: { id }, data });
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { passwordHash: _hash, ...safeEmployee } = employee;
    return safeEmployee;
  } catch (err) {
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === 'P2025'
    ) {
      const notFound = new Error(`Employee '${id}' not found`);
      (notFound as Error & { statusCode: number }).statusCode = 404;
      throw notFound;
    }
    throw err;
  }
}
