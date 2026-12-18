import { Request, Response, NextFunction, RequestHandler } from 'express';
import { EmployeeRole } from '../types/workOrder';

/**
 * Factory that returns Express middleware enforcing that the authenticated
 * user has one of the specified roles.
 *
 * Must be used after `authenticate` middleware (which attaches `req.user`).
 * Returns 401 if no user is attached, 403 if the role is insufficient.
 *
 * Usage:
 *   router.get('/admin-only', authenticate, requireRole('ADMIN'), handler);
 *   router.get('/staff', authenticate, requireRole('ADMIN', 'ADVISOR'), handler);
 */
export function requireRole(...roles: EmployeeRole[]): RequestHandler {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    if (!roles.includes(req.user.role)) {
      res.status(403).json({ error: 'Forbidden: insufficient role' });
      return;
    }
    next();
  };
}
