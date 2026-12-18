import { Router } from 'express';
import { PrismaClient } from '@prisma/client';
import { CustomerService } from '../services/CustomerService';
import { requireRole } from '../middleware/requireRole';

/**
 * Creates and returns the customers router.
 * All routes require authentication (enforced by the caller in index.ts).
 * Write operations (POST, PATCH, DELETE) are restricted to ADMIN and ADVISOR roles.
 */
export function createCustomerRouter(prisma: PrismaClient): Router {
  const router = Router();

  /**
   * GET /api/customers/search?q=<query>
   * Search customers by fullName or phone.
   * Must be declared before /:id to avoid "search" being treated as an ID.
   */
  router.get('/search', async (req, res): Promise<void> => {
    const q = req.query.q;
    if (typeof q !== 'string' || q.trim() === '') {
      res.status(400).json({ error: 'Missing search query', details: 'q parameter is required and must be a non-empty string' });
      return;
    }

    try {
      const customers = await CustomerService.search(prisma, q.trim());
      res.json(customers);
    } catch (err) {
      const error = err as Error & { statusCode?: number };
      res.status(error.statusCode ?? 500).json({ error: error.message });
    }
  });

  /**
   * GET /api/customers
   * Returns all non-soft-deleted customers.
   */
  router.get('/', async (_req, res): Promise<void> => {
    try {
      const customers = await CustomerService.findAll(prisma);
      res.json(customers);
    } catch (err) {
      const error = err as Error & { statusCode?: number };
      res.status(error.statusCode ?? 500).json({ error: error.message });
    }
  });

  /**
   * GET /api/customers/:id
   * Returns a single customer with their non-soft-deleted vehicles.
   */
  router.get('/:id', async (req, res): Promise<void> => {
    try {
      const customer = await CustomerService.findById(prisma, req.params.id);
      res.json(customer);
    } catch (err) {
      const error = err as Error & { statusCode?: number };
      res.status(error.statusCode ?? 500).json({ error: error.message });
    }
  });

  /**
   * POST /api/customers
   * Creates a new customer.
   * Requires ADMIN or ADVISOR role.
   */
  router.post('/', requireRole('ADMIN', 'ADVISOR'), async (req, res): Promise<void> => {
    const { fullName, phone, email } = req.body as {
      fullName?: unknown;
      phone?: unknown;
      email?: unknown;
    };

    if (typeof fullName !== 'string' || fullName.trim() === '') {
      res.status(400).json({ error: 'fullName is required', details: 'fullName must be a non-empty string' });
      return;
    }
    if (typeof phone !== 'string' || phone.trim() === '') {
      res.status(400).json({ error: 'phone is required', details: 'phone must be a non-empty string' });
      return;
    }
    if (email !== undefined && email !== null && typeof email !== 'string') {
      res.status(400).json({ error: 'Invalid field', details: 'email must be a string or null' });
      return;
    }

    try {
      const customer = await CustomerService.create(prisma, {
        fullName: fullName.trim(),
        phone: phone.trim(),
        email: typeof email === 'string' ? email.trim() : undefined,
      });
      res.status(201).json(customer);
    } catch (err) {
      const error = err as Error & { statusCode?: number };
      res.status(error.statusCode ?? 500).json({ error: error.message });
    }
  });

  /**
   * PATCH /api/customers/:id
   * Updates allowed fields (fullName, phone, email).
   * Requires ADMIN or ADVISOR role.
   */
  router.patch('/:id', requireRole('ADMIN', 'ADVISOR'), async (req, res): Promise<void> => {
    const { fullName, phone, email } = req.body as {
      fullName?: unknown;
      phone?: unknown;
      email?: unknown;
    };

    // Validate that at least one field is provided
    if (fullName === undefined && phone === undefined && email === undefined) {
      res.status(400).json({ error: 'No fields to update', details: 'Provide at least one of: fullName, phone, email' });
      return;
    }

    if (fullName !== undefined && (typeof fullName !== 'string' || fullName.trim() === '')) {
      res.status(400).json({ error: 'Invalid field', details: 'fullName must be a non-empty string' });
      return;
    }
    if (phone !== undefined && (typeof phone !== 'string' || phone.trim() === '')) {
      res.status(400).json({ error: 'Invalid field', details: 'phone must be a non-empty string' });
      return;
    }
    if (email !== undefined && email !== null && typeof email !== 'string') {
      res.status(400).json({ error: 'Invalid field', details: 'email must be a string or null' });
      return;
    }

    try {
      const updated = await CustomerService.update(prisma, req.params['id'] as string, {
        ...(fullName !== undefined && { fullName: (fullName as string).trim() }),
        ...(phone !== undefined && { phone: (phone as string).trim() }),
        ...(email !== undefined && { email: email === null ? null : (email as string).trim() }),
      });
      res.json(updated);
    } catch (err) {
      const error = err as Error & { statusCode?: number };
      res.status(error.statusCode ?? 500).json({ error: error.message });
    }
  });

  /**
   * DELETE /api/customers/:id
   * Soft-deletes a customer (sets deletedAt). Never hard-deletes.
   * Requires ADMIN or ADVISOR role.
   */
  router.delete('/:id', requireRole('ADMIN', 'ADVISOR'), async (req, res): Promise<void> => {
    try {
      const customer = await CustomerService.softDelete(prisma, req.params['id'] as string);
      res.json({ message: 'Customer deleted', customer });
    } catch (err) {
      const error = err as Error & { statusCode?: number };
      res.status(error.statusCode ?? 500).json({ error: error.message });
    }
  });

  return router;
}
