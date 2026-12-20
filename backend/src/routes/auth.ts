import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { prisma } from '../prisma';

const router = Router();

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

router.post('/login', async (req: Request, res: Response): Promise<void> => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Validation error', details: parsed.error.errors });
    return;
  }

  const { email, password } = parsed.data;

  try {
    const employee = await prisma.employee.findUnique({ where: { email } });
    if (!employee) {
      res.status(401).json({ error: 'Invalid credentials' });
      return;
    }

    const passwordMatch = await bcrypt.compare(password, employee.passwordHash);
    if (!passwordMatch) {
      res.status(401).json({ error: 'Invalid credentials' });
      return;
    }

    const secret = process.env.JWT_SECRET;
    if (!secret) {
      res.status(500).json({ error: 'Server configuration error' });
      return;
    }

    const token = jwt.sign(
      { sub: employee.id, role: employee.role },
      secret,
      { expiresIn: '8h' }
    );

    res.status(200).json({
      token,
      employee: {
        id: employee.id,
        fullName: employee.fullName,
        role: employee.role,
      },
    });
  } catch (_err) {
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
