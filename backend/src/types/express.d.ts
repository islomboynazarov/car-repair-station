import { EmployeeRole } from './workOrder';

declare global {
  namespace Express {
    interface Request {
      user?: { id: string; role: EmployeeRole };
    }
  }
}
