import crypto from "crypto";
import { config } from "./config";

export function generateRefreshToken(): string {
  return crypto.randomBytes(48).toString("base64url");
}

export function hashRefreshToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function refreshTokenExpiry(): Date {
  const expires = new Date();
  expires.setDate(expires.getDate() + config.refreshTokenTtlDays);
  return expires;
}

export function refreshTokenOverlapExpiry(): Date {
  const expires = new Date();
  expires.setSeconds(expires.getSeconds() + config.refreshTokenOverlapSeconds);
  return expires;
}