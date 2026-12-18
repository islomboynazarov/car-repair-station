import { PrismaClient, Vehicle } from '@prisma/client';

export interface CreateVehicleData {
  customerId: string;
  make: string;
  model: string;
  year: number;
  vin: string;
  licensePlate: string;
  mileage: number;
  color: string;
  photoUrl?: string;
}

export interface UpdateVehicleData {
  make?: string;
  model?: string;
  year?: number;
  vin?: string;
  licensePlate?: string;
  mileage?: number;
  color?: string;
  photoUrl?: string | null;
}

/**
 * Service layer for Vehicle CRUD operations.
 * Enforces soft-delete: Vehicle records are NEVER hard-deleted.
 */
export const VehicleService = {
  /**
   * Create a new vehicle.
   * Validates that the customerId references an active (non-soft-deleted) customer.
   * Throws 409 if the VIN is already in use.
   */
  async create(prisma: PrismaClient, data: CreateVehicleData): Promise<Vehicle> {
    // Validate customer exists and is not soft-deleted
    const customer = await prisma.customer.findFirst({
      where: { id: data.customerId, deletedAt: null },
    });
    if (!customer) {
      const err = new Error('Customer not found');
      (err as Error & { statusCode: number }).statusCode = 404;
      throw err;
    }

    // Check for duplicate VIN
    const existingVin = await prisma.vehicle.findFirst({
      where: { vin: data.vin },
    });
    if (existingVin) {
      const err = new Error('A vehicle with this VIN already exists');
      (err as Error & { statusCode: number }).statusCode = 409;
      throw err;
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
  async findAll(prisma: PrismaClient): Promise<Vehicle[]> {
    return prisma.vehicle.findMany({
      where: { deletedAt: null },
      orderBy: { id: 'asc' },
    });
  },

  /**
   * Return a single vehicle by ID.
   * Throws 404 if the vehicle is not found or is soft-deleted.
   */
  async findById(prisma: PrismaClient, id: string): Promise<Vehicle> {
    const vehicle = await prisma.vehicle.findFirst({
      where: { id, deletedAt: null },
    });
    if (!vehicle) {
      const err = new Error('Vehicle not found');
      (err as Error & { statusCode: number }).statusCode = 404;
      throw err;
    }
    return vehicle;
  },

  /**
   * Update editable fields of a vehicle.
   * Returns the updated vehicle record.
   */
  async update(prisma: PrismaClient, id: string, data: UpdateVehicleData): Promise<Vehicle> {
    const vehicle = await prisma.vehicle.findFirst({
      where: { id, deletedAt: null },
    });
    if (!vehicle) {
      const err = new Error('Vehicle not found');
      (err as Error & { statusCode: number }).statusCode = 404;
      throw err;
    }

    // If VIN is being updated, check for conflicts
    if (data.vin && data.vin !== vehicle.vin) {
      const conflicting = await prisma.vehicle.findFirst({
        where: { vin: data.vin },
      });
      if (conflicting) {
        const err = new Error('A vehicle with this VIN already exists');
        (err as Error & { statusCode: number }).statusCode = 409;
        throw err;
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
  async softDelete(prisma: PrismaClient, id: string): Promise<Vehicle> {
    const vehicle = await prisma.vehicle.findFirst({
      where: { id, deletedAt: null },
    });
    if (!vehicle) {
      const err = new Error('Vehicle not found');
      (err as Error & { statusCode: number }).statusCode = 404;
      throw err;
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
  async search(prisma: PrismaClient, q: string): Promise<Vehicle[]> {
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
