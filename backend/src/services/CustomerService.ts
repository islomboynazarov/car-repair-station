import { PrismaClient, Customer, Vehicle } from '@prisma/client';

export interface CreateCustomerData {
  fullName: string;
  phone: string;
  email?: string;
}

export interface UpdateCustomerData {
  fullName?: string;
  phone?: string;
  email?: string | null;
}

export type CustomerWithVehicles = Customer & { vehicles: Vehicle[] };

/**
 * Service layer for Customer CRUD operations.
 * Enforces soft-delete: Customer records are NEVER hard-deleted.
 */
export const CustomerService = {
  /**
   * Create a new customer.
   * Throws a 409-style conflict error if the phone number is already in use.
   */
  async create(prisma: PrismaClient, data: CreateCustomerData): Promise<Customer> {
    const existing = await prisma.customer.findFirst({
      where: { phone: data.phone, deletedAt: null },
    });
    if (existing) {
      const err = new Error('A customer with this phone number already exists');
      (err as Error & { statusCode: number }).statusCode = 409;
      throw err;
    }

    // Also check soft-deleted records to avoid unique constraint violation on phone
    const existingAny = await prisma.customer.findFirst({
      where: { phone: data.phone },
    });
    if (existingAny) {
      const err = new Error('A customer with this phone number already exists');
      (err as Error & { statusCode: number }).statusCode = 409;
      throw err;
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
   * Return all non-soft-deleted customers.
   */
  async findAll(prisma: PrismaClient): Promise<Customer[]> {
    return prisma.customer.findMany({
      where: { deletedAt: null },
      orderBy: { createdAt: 'desc' },
    });
  },

  /**
   * Return a single customer with their non-soft-deleted vehicles.
   * Throws 404 if the customer is not found or is soft-deleted.
   */
  async findById(prisma: PrismaClient, id: string): Promise<CustomerWithVehicles> {
    const customer = await prisma.customer.findFirst({
      where: { id, deletedAt: null },
      include: {
        vehicles: {
          where: { deletedAt: null },
        },
      },
    });
    if (!customer) {
      const err = new Error('Customer not found');
      (err as Error & { statusCode: number }).statusCode = 404;
      throw err;
    }
    return customer;
  },

  /**
   * Update allowed fields (fullName, phone, email).
   * Returns the updated customer record.
   */
  async update(prisma: PrismaClient, id: string, data: UpdateCustomerData): Promise<Customer> {
    // Verify the customer exists and is not soft-deleted
    const customer = await prisma.customer.findFirst({
      where: { id, deletedAt: null },
    });
    if (!customer) {
      const err = new Error('Customer not found');
      (err as Error & { statusCode: number }).statusCode = 404;
      throw err;
    }

    // If phone is being updated, check for conflicts
    if (data.phone && data.phone !== customer.phone) {
      const conflicting = await prisma.customer.findFirst({
        where: { phone: data.phone },
      });
      if (conflicting) {
        const err = new Error('A customer with this phone number already exists');
        (err as Error & { statusCode: number }).statusCode = 409;
        throw err;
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
  async softDelete(prisma: PrismaClient, id: string): Promise<Customer> {
    const customer = await prisma.customer.findFirst({
      where: { id, deletedAt: null },
    });
    if (!customer) {
      const err = new Error('Customer not found');
      (err as Error & { statusCode: number }).statusCode = 404;
      throw err;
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
  async search(prisma: PrismaClient, q: string): Promise<Customer[]> {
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
