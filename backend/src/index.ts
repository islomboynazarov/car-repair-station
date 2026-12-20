import 'dotenv/config';
import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import authRouter from './routes/auth';
import customersRouter from './routes/customers';
import vehiclesRouter from './routes/vehicles';
import servicesRouter from './routes/services';
import partsRouter from './routes/parts';
import workOrdersRouter from './routes/workOrders';

const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors());
app.use(express.json());

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'car-repair-station-api' });
});

app.use('/api/auth', authRouter);
app.use('/api/customers', customersRouter);
app.use('/api/vehicles', vehiclesRouter);
app.use('/api/services', servicesRouter);
app.use('/api/parts', partsRouter);
// workOrdersRouter nests the lineItemsRouter at /:id/line-items internally
app.use('/api/work-orders', workOrdersRouter);

// Global error handler (must be AFTER all routes)
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Backend running on http://localhost:${PORT}`);
  });
}

export default app;
