import { PrismaClient } from '@prisma/client';
import { PrismaLibSql } from '@prisma/adapter-libsql';
import bcrypt from 'bcryptjs';

const dbUrl = process.env.DATABASE_URL ?? 'file:./dev.db';
const adapter = new PrismaLibSql({ url: dbUrl });
const prisma = new PrismaClient({ adapter });

async function main() {
  const employees = [
    {
      fullName: 'Admin User',
      email: 'admin@example.com',
      password: 'admin123',
      role: 'ADMIN' as const,
      hourlyRate: 50,
    },
    {
      fullName: 'Service Advisor',
      email: 'advisor@example.com',
      password: 'advisor123',
      role: 'ADVISOR' as const,
      hourlyRate: 35,
    },
    {
      fullName: 'Lead Mechanic',
      email: 'mechanic@example.com',
      password: 'mechanic123',
      role: 'MECHANIC' as const,
      hourlyRate: 30,
    },
  ];

  for (const emp of employees) {
    const passwordHash = await bcrypt.hash(emp.password, 10);
    await prisma.employee.upsert({
      where: { email: emp.email },
      update: { passwordHash },
      create: {
        fullName: emp.fullName,
        email: emp.email,
        role: emp.role,
        hourlyRate: emp.hourlyRate,
        passwordHash,
      },
    });
    console.log(`Seeded employee: ${emp.email} (${emp.role})`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
