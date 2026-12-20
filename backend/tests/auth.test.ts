import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';
import { PrismaLibSql } from '@prisma/adapter-libsql';
import { execSync } from 'child_process';
import path from 'path';
import app from '../src/index';
import { verifyToken, requireRole } from '../src/middleware/auth';
import express, { Request, Response } from 'express';

// Create a test prisma client using the test DB set via vitest.config.ts
function createTestPrisma() {
  const url = process.env.DATABASE_URL ?? 'file:./prisma/test.db';
  const adapter = new PrismaLibSql({ url });
  return new PrismaClient({ adapter });
}

const testPrisma = createTestPrisma();

// Test employees
const testEmployees = [
  {
    fullName: 'Test Admin',
    email: 'testadmin@example.com',
    password: 'adminpass123',
    role: 'ADMIN' as const,
    hourlyRate: 50,
  },
  {
    fullName: 'Test Mechanic',
    email: 'testmechanic@example.com',
    password: 'mechanicpass123',
    role: 'MECHANIC' as const,
    hourlyRate: 30,
  },
];

// Register protected test routes on the main app for RBAC testing
app.get('/api/test/admin-only', verifyToken, requireRole('ADMIN'), (_req: Request, res: Response) => {
  res.json({ message: 'admin access granted' });
});

app.get('/api/test/protected', verifyToken, (_req: Request, res: Response) => {
  res.json({ message: 'protected access granted' });
});

beforeAll(async () => {
  // Apply all migrations to the test database
  execSync('npx prisma migrate deploy', {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env },
    stdio: 'pipe',
  });

  // Seed test employees
  for (const emp of testEmployees) {
    const passwordHash = await bcrypt.hash(emp.password, 10);
    await testPrisma.employee.upsert({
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
  }
});

afterAll(async () => {
  // Clean up test employees
  for (const emp of testEmployees) {
    await testPrisma.employee.deleteMany({ where: { email: emp.email } });
  }
  await testPrisma.$disconnect();
});

describe('POST /api/auth/login', () => {
  it('returns token and employee info with valid credentials', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'testadmin@example.com', password: 'adminpass123' });

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('token');
    expect(res.body).toHaveProperty('employee');
    expect(res.body.employee).toHaveProperty('id');
    expect(res.body.employee.fullName).toBe('Test Admin');
    expect(res.body.employee.role).toBe('ADMIN');
    expect(typeof res.body.token).toBe('string');
  });

  it('returns 401 with invalid password', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'testadmin@example.com', password: 'wrongpassword' });

    expect(res.status).toBe(401);
    expect(res.body).toHaveProperty('error', 'Invalid credentials');
  });

  it('returns 401 with nonexistent email', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'nobody@example.com', password: 'somepassword' });

    expect(res.status).toBe(401);
    expect(res.body).toHaveProperty('error', 'Invalid credentials');
  });

  it('returns 400 with missing email field', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ password: 'somepassword' });

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error', 'Validation error');
  });

  it('returns 400 with missing password field', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'testadmin@example.com' });

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error', 'Validation error');
  });

  it('returns 400 with empty body', async () => {
    const res = await request(app).post('/api/auth/login').send({});

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error', 'Validation error');
  });
});

describe('Protected routes - verifyToken middleware', () => {
  it('returns 401 when no Authorization header is provided', async () => {
    const res = await request(app).get('/api/test/protected');

    expect(res.status).toBe(401);
    expect(res.body).toHaveProperty('error', 'Unauthorized');
  });

  it('returns 401 when invalid token is provided', async () => {
    const res = await request(app)
      .get('/api/test/protected')
      .set('Authorization', 'Bearer invalidtoken');

    expect(res.status).toBe(401);
    expect(res.body).toHaveProperty('error', 'Unauthorized');
  });

  it('returns 200 when valid token is provided', async () => {
    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ email: 'testadmin@example.com', password: 'adminpass123' });

    const { token } = loginRes.body as { token: string };

    const res = await request(app)
      .get('/api/test/protected')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
  });
});

describe('Protected routes - requireRole middleware', () => {
  it('returns 403 when user has wrong role (MECHANIC accessing ADMIN-only route)', async () => {
    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ email: 'testmechanic@example.com', password: 'mechanicpass123' });

    const { token } = loginRes.body as { token: string };

    const res = await request(app)
      .get('/api/test/admin-only')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(403);
    expect(res.body).toHaveProperty('error', 'Forbidden');
  });

  it('returns 200 when user has correct role (ADMIN accessing ADMIN-only route)', async () => {
    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ email: 'testadmin@example.com', password: 'adminpass123' });

    const { token } = loginRes.body as { token: string };

    const res = await request(app)
      .get('/api/test/admin-only')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
  });

  it('returns 401 when no token provided on role-protected route', async () => {
    const res = await request(app).get('/api/test/admin-only');

    expect(res.status).toBe(401);
    expect(res.body).toHaveProperty('error', 'Unauthorized');
  });
});
