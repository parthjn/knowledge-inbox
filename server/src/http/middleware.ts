import { randomUUID } from "node:crypto";
import type { ErrorRequestHandler, RequestHandler } from "express";
import { pinoHttp } from "pino-http";
import { AppError } from "../lib/errors.js";
import type { Logger } from "../logger.js";

/** Structured access log; every request gets an id (honours an incoming X-Request-Id). */
export function requestLogger(logger: Logger): RequestHandler {
  return pinoHttp({
    logger,
    genReqId: (req, res) => {
      const id = (req.headers["x-request-id"] as string | undefined) ?? randomUUID();
      res.setHeader("x-request-id", id);
      return id;
    },
    customLogLevel: (_req, res, err) => (err || res.statusCode >= 500 ? "error" : res.statusCode >= 400 ? "warn" : "info"),
    serializers: {
      req: (req) => ({ id: req.id, method: req.method, url: req.url }),
      res: (res) => ({ statusCode: res.statusCode }),
    },
  });
}

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(new AppError(404, "ROUTE_NOT_FOUND", `No route for ${req.method} ${req.path}`));
};

/**
 * Single place that turns errors into HTTP responses:
 *   { "error": { "code", "message", "details"?, "requestId" } }
 * Unexpected errors are logged with their stack and reported as a generic 500.
 */
export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  const appError = toAppError(err);
  if (appError.status >= 500) req.log.error({ err }, "request failed");
  else req.log.warn({ code: appError.code, reason: appError.message }, "request rejected");

  res.status(appError.status).json({
    error: {
      code: appError.code,
      message: appError.message,
      ...(appError.details !== undefined ? { details: appError.details } : {}),
      requestId: req.id,
    },
  });
};

function toAppError(err: unknown): AppError {
  if (err instanceof AppError) return err;
  // Errors raised by express.json() (body-parser).
  const type = (err as { type?: string })?.type;
  if (type === "entity.parse.failed") return new AppError(400, "INVALID_JSON", "Request body is not valid JSON");
  if (type === "entity.too.large") return new AppError(413, "PAYLOAD_TOO_LARGE", "Request body is too large");
  return new AppError(500, "INTERNAL_ERROR", "Something went wrong on our side");
}

/** Rejects non-JSON bodies on write endpoints with 415 rather than a confusing validation error. */
export const requireJson: RequestHandler = (req, _res, next) => {
  if (["POST", "PUT", "PATCH"].includes(req.method) && !req.is("application/json")) {
    return next(new AppError(415, "UNSUPPORTED_MEDIA_TYPE", "Content-Type must be application/json"));
  }
  next();
};
