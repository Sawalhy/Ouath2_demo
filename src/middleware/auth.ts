import type { NextFunction, Request, Response } from "express";
import { errors } from "../lib/errors";
import { verifyAccessToken } from "../lib/jwt";

export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) {
    return next(errors.unauthorized("Missing access token", "AUTH_REQUIRED"));
  }

  const token = header.slice("Bearer ".length).trim();
  try {
    const payload = verifyAccessToken(token);
    req.auth = { userId: payload.sub, sessionId: payload.sid };
    return next();
  } catch (error) {
    return next(errors.unauthorized("Invalid access token", "AUTH_INVALID"));
  }
}
