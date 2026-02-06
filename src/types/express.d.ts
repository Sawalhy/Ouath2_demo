import type { Request } from "express";

declare module "express-serve-static-core" {
  interface Request {
    auth?: {
      userId: string;
      sessionId?: string;
    };
  }
}

export type AuthedRequest = Request;
