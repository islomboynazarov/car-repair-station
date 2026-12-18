import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { PrismaClient } from '@prisma/client';
import { createAuthRouter } from './routes/auth';
import { createCustomerRouter } from './routes/customers';
import { createVehicleRouter } from './routes/vehicles';
import { authenticate } from './middleware/authenticate';
import { requireRole } from './middleware/requireRole';
import { createEmployeeRouter } from './routes/employees';
import { createServiceRouter } from './routes/services';
import { createPartRouter } from './routes/parts';
import { createWorkOrderRouter } from './routes/workOrders';
import { createLineItemRouter } from './routes/lineItems';
import { createPaymentRouter } from './routes/payments';
import { createSearchRouter } from './routes/search';

/**
 * Creates and returns a configured Express application instance.
 *
 * The Prisma client is injected so that tests can pass `testPrisma` while
 * the production entry point passes a real `PrismaClient`.
 * This function does NOT call `app.listen()`.
 */
export function createApp(prisma: PrismaClient): express.Application {
  const app = express();

  app.use(cors());
  app.use(express.json());

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'car-repair-station-api' });
  });

  // Auth routes
  app.use('/api/auth', createAuthRouter(prisma));

  // Customer & Vehicle routes (INC-06)
  app.use('/api/customers', authenticate, createCustomerRouter(prisma));
  app.use('/api/vehicles', authenticate, createVehicleRouter(prisma));

  // Employee, Service & Part catalog routes (INC-07)
  app.use('/api/employees', authenticate, createEmployeeRouter(prisma));
  app.use('/api/services', authenticate, createServiceRouter(prisma));
  app.use('/api/parts', authenticate, createPartRouter(prisma));

  // Work Order routes (INC-08)
  app.use('/api/work-orders', authenticate, createWorkOrderRouter(prisma));
  // Line Item routes (INC-08) — also mounted at /api/work-orders; handles /:id/line-items
  app.use('/api/work-orders', authenticate, createLineItemRouter(prisma));
  // Payment routes (INC-10) — mounted at /api/work-orders/:id/payments
  app.use('/api/work-orders/:id/payments', authenticate, createPaymentRouter(prisma));

  // Global search route (INC-11)
  app.use('/api/search', authenticate, createSearchRouter(prisma));

  // Protected test/ping route — used in RBAC integration tests
  // Requires a valid JWT with role ADMIN
  app.get('/api/ping', authenticate, requireRole('ADMIN'), (_req, res) => {
    res.json({ pong: true });
  });

  return app;
}

// Bootstrap only when this file is the direct entry point (not when imported)
if (require.main === module) {
  const prisma = new PrismaClient();
  const app = createApp(prisma);
  const PORT = process.env.PORT || 3001;
  app.listen(PORT, () => {
    console.log(`Backend running on http://localhost:${PORT}`);
  });
}
