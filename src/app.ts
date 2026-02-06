import crypto from "crypto";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import pinoHttp from "pino-http";
import { authRouter } from "./routes/auth";
import { oauthRouter } from "./routes/oauth";
import { healthRouter } from "./routes/health";
import { meRouter } from "./routes/me";
import { errorHandler } from "./middleware/error";

export function createApp() {
  const app = express();

  app.disable("x-powered-by");
  app.use(helmet());
  app.use(cors());
  app.use(cookieParser()); // Required for OAuth state cookies
  app.use(express.json({ limit: "1mb" }));
  app.use(
    pinoHttp({
      // Generate request ID or use incoming x-request-id header
      genReqId: (req) =>
        (req.headers["x-request-id"] as string) || crypto.randomUUID(),
      // Include request ID in response headers for client correlation
      customSuccessMessage: (_req, res) => {
        return `request completed with status ${res.statusCode}`;
      },
      customErrorMessage: (_req, res) => {
        return `request failed with status ${res.statusCode}`;
      },
    })
  );

  app.use(healthRouter);
  app.use(authRouter);
  app.use(oauthRouter);
  app.use(meRouter);

  app.use(errorHandler);

  return app;
}
