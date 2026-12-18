import { PrismaClient, EmployeeRole } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main(): Promise<void> {
  console.log('Starting seed...');

  // --- Employee (ADMIN) ---
  const passwordHash = await bcrypt.hash('admin123', 10);
  const admin = await prisma.employee.upsert({
    where: { id: 'seed-admin-employee' },
    update: {},
    create: {
      id: 'seed-admin-employee',
      fullName: 'Admin User',
      role: EmployeeRole.ADMIN,
      hourlyRate: 0,
      passwordHash,
    },
  });
  console.log(`Employee (ADMIN): ${admin.fullName}`);

  // Create a sample MECHANIC employee for assigning to work orders later
  const mechanicHash = await bcrypt.hash('mechanic123', 10);
  const mechanic = await prisma.employee.upsert({
    where: { id: 'seed-mechanic-employee' },
    update: {},
    create: {
      id: 'seed-mechanic-employee',
      fullName: 'John Mechanic',
      role: EmployeeRole.MECHANIC,
      hourlyRate: 25.0,
      specialization: 'Engine & Transmission',
      passwordHash: mechanicHash,
    },
  });
  console.log(`Employee (MECHANIC): ${mechanic.fullName}`);

  // --- Customer ---
  const customer = await prisma.customer.upsert({
    where: { phone: '+12345678901' },
    update: {},
    create: {
      fullName: 'Jane Doe',
      phone: '+12345678901',
      email: 'jane.doe@example.com',
    },
  });
  console.log(`Customer: ${customer.fullName}`);

  // --- Vehicle ---
  const vehicle = await prisma.vehicle.upsert({
    where: { vin: '1HGCM82633A123456' },
    update: {},
    create: {
      customerId: customer.id,
      make: 'Honda',
      model: 'Accord',
      year: 2022,
      vin: '1HGCM82633A123456',
      licensePlate: 'ABC-1234',
      mileage: 15000,
      color: 'Silver',
    },
  });
  console.log(`Vehicle: ${vehicle.year} ${vehicle.make} ${vehicle.model}`);

  // --- Service ---
  const service = await prisma.service.upsert({
    where: { code: 'OIL-CHANGE-FULL' },
    update: {},
    create: {
      code: 'OIL-CHANGE-FULL',
      name: 'Full Synthetic Oil Change',
      standardHours: 0.5,
      price: 59.99,
    },
  });
  console.log(`Service: ${service.name}`);

  // Additional sample services
  await prisma.service.upsert({
    where: { code: 'TIRE-ROTATE' },
    update: {},
    create: {
      code: 'TIRE-ROTATE',
      name: 'Tire Rotation',
      standardHours: 0.75,
      price: 39.99,
    },
  });

  await prisma.service.upsert({
    where: { code: 'BRAKE-INSPECT' },
    update: {},
    create: {
      code: 'BRAKE-INSPECT',
      name: 'Brake Inspection',
      standardHours: 1.0,
      price: 49.99,
    },
  });

  // --- Part ---
  const part = await prisma.part.upsert({
    where: { sku: 'OIL-5W30-5Q' },
    update: {},
    create: {
      sku: 'OIL-5W30-5Q',
      name: 'Full Synthetic Motor Oil 5W-30 5Qt',
      purchasePrice: 24.99,
      salePrice: 39.99,
    },
  });
  console.log(`Part: ${part.name}`);

  // Additional sample parts
  await prisma.part.upsert({
    where: { sku: 'OIL-FILTER-001' },
    update: {},
    create: {
      sku: 'OIL-FILTER-001',
      name: 'OEM Oil Filter',
      purchasePrice: 5.0,
      salePrice: 12.99,
    },
  });

  await prisma.part.upsert({
    where: { sku: 'AIR-FILTER-001' },
    update: {},
    create: {
      sku: 'AIR-FILTER-001',
      name: 'Engine Air Filter',
      purchasePrice: 8.5,
      salePrice: 19.99,
    },
  });

  console.log('Seed complete!');
}

main()
  .catch((error: unknown) => {
    console.error('Seed failed:', error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
