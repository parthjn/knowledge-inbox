/**
 * Application errors carry an HTTP status and a stable machine-readable code.
 * The error middleware turns them into a consistent JSON envelope; anything
 * that is NOT an AppError is treated as an unexpected 500.
 */
export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class ValidationError extends AppError {
  constructor(message: string, details?: unknown) {
    super(400, "VALIDATION_ERROR", message, details);
  }
}

export class NotFoundError extends AppError {
  constructor(message: string) {
    super(404, "NOT_FOUND", message);
  }
}

/** A dependency we call (LLM / embedding API) failed or returned garbage. */
export class UpstreamError extends AppError {
  constructor(message: string, details?: unknown) {
    super(502, "UPSTREAM_ERROR", message, details);
  }
}

/** Fetching a user-supplied URL failed. Recorded on the item, not thrown to the client. */
export class FetchError extends AppError {
  constructor(message: string) {
    super(422, "FETCH_FAILED", message);
  }
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
