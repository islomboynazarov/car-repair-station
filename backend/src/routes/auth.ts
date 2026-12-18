import { Router } from 'express';
import { PrismaClient } from '@prisma/client';
import { comparePassword } from '../utils/password';
import { signToken } from '../utils/jwt';
import { EmployeeRole } from '../types/workOrder';

/**
 * Creates and returns the auth router.
 *
 * The Prisma client is injected so the same router factory can be used
 * in tests (with testPrisma) and in production (with the real client).
 *
 * Login identifier: `fullName` (Employee has no email field per the schema).
 */
export function createAuthRouter(prisma: PrismaClient): Router {
  const router = Router();

  /**
   * POST /api/auth/login
   * Body: { fullName: string, password: string }
   * Response 200: { token: string }
   * Response 401: { error: "Invalid credentials" }
   */
  router.post('/login', async (req, res): Promise<void> => {
    const { fullName, password } = req.body as {
      fullName?: unknown;
      password?: unknown;
    };

    if (typeof fullName !== 'string' || fullName.trim() === '') {
      res.status(400).json({ error: 'fullName is required', details: 'fullName must be a non-empty string' });
      return;
    }
    if (typeof password !== 'string' || password === '') {
      res.status(400).json({ error: 'password is required', details: 'password must be a non-empty string' });
      return;
    }

    const employee = await prisma.employee.findFirst({
      where: { fullName: fullName.trim() },
    });

    if (!employee) {
      res.status(401).json({ error: 'Invalid credentials' });
      return;
    }

    const passwordValid = await comparePassword(password, employee.passwordHash);
    if (!passwordValid) {
      res.status(401).json({ error: 'Invalid credentials' });
      return;
    }

    const token = signToken({
      sub: employee.id,
      role: employee.role as EmployeeRole,
    });

    res.json({ token });
  });

  return router;
}
