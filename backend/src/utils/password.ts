import bcrypt from 'bcryptjs';

/**
 * Hashes a plain-text password using bcryptjs with 10 salt rounds.
 */
export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, 10);
}

/**
 * Compares a plain-text password against a stored hash.
 * Returns true if they match.
 */
export async function comparePassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}
