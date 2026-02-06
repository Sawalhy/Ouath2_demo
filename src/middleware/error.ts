import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { HttpError } from "../lib/errors";

export function errorHandler(
  err: Error,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (err instanceof ZodError) {
    req.log.warn({ validationErrors: err.issues }, "Validation failed");
    res.status(400).json({
      error: "VALIDATION_ERROR",
      message: err.issues.map((issue) => issue.message).join(", "),
    });
    return;
  }

  if (err instanceof HttpError) {
    // Log server errors (5xx) as error, client errors (4xx) as warn
    if (err.status >= 500) {
      req.log.error({ err }, err.message);
    } else {
      req.log.warn({ err }, err.message);
    }
    res.status(err.status).json({ error: err.code, message: err.message });
    return;
  }

  // Unexpected errors - always log with full stack trace
  req.log.error({ err }, "Unexpected error");
  res.status(500).json({ error: "INTERNAL", message: "Unexpected error" });
}
