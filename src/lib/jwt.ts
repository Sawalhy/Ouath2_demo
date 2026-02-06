import jwt from "jsonwebtoken";
import { config } from "./config";

export type AccessTokenPayload = {
  sub: string;
  sid?: string;
};

export function signAccessToken(payload: AccessTokenPayload): string {
  const expiresInSeconds = config.accessTokenTtlMinutes * 60;
  return jwt.sign(payload, config.jwtSecret, { expiresIn: expiresInSeconds });
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  return jwt.verify(token, config.jwtSecret) as AccessTokenPayload;
}
