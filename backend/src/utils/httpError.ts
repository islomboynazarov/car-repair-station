/**
 * Creates an Error enriched with an HTTP status code.
 *
 * Usage:
 *   throw httpError('Not found', 404);
 *
 * Route-level catch blocks can then read `error.statusCode` to decide which
 * HTTP status to send:
 *   const error = err as Error & { statusCode?: number };
 *   res.status(error.statusCode ?? 500).json({ error: error.message });
 */
export function httpError(message: string, statusCode: number): Error {
  const err = new Error(message) as Error & { statusCode: number };
  err.statusCode = statusCode;
  return err;
}
