import jwt from 'jsonwebtoken';
import { EmployeeRole } from '../types/workOrder';

export interface JwtPayload {
  sub: string;
  role: EmployeeRole;
}

function getSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error('JWT_SECRET environment variable is not set');
  }
  return secret;
}

/**
 * Signs a JWT token containing the given payload.
 * Token expires in 8 hours.
 */
export function signToken(payload: JwtPayload): string {
  return jwt.sign(payload, getSecret(), { expiresIn: '8h' });
}

/**
 * Verifies a JWT token and returns the decoded payload.
 * Throws if the token is invalid or expired.
 */
export function verifyToken(token: string): JwtPayload {
  const decoded = jwt.verify(token, getSecret());
  return decoded as JwtPayload;
}
