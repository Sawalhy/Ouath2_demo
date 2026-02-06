import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db";
import { errors } from "../lib/errors";
import { signAccessToken } from "../lib/jwt";
import { hashPassword, verifyPassword } from "../lib/password";
import {
  generateRefreshToken,
  hashRefreshToken,
  refreshTokenExpiry,
  refreshTokenOverlapExpiry,
} from "../lib/refreshToken";
import { authRateLimit } from "../middleware/rateLimit";

export const authRouter = Router();

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  name: z.string().min(1).optional(),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(16),
});

const logoutSchema = refreshSchema;

authRouter.post("/auth/register", authRateLimit, async (req, res, next) => {
  try {
    const input = registerSchema.parse(req.body);
    const emailNormalized = input.email.trim().toLowerCase();

    const existing = await prisma.user.findFirst({
      where: { emailNormalized },
      select: { id: true },
    });

    if (existing) {
      throw errors.conflict("Email already registered", "EMAIL_EXISTS");
    }

    const passwordHash = await hashPassword(input.password);
    const refreshToken = generateRefreshToken();
    const refreshTokenHash = hashRefreshToken(refreshToken);
    const refreshTokenExpiresAt = refreshTokenExpiry();

    const user = await prisma.user.create({
      data: {
        email: input.email,
        emailNormalized,
        name: input.name,
        credentials: { create: { passwordHash } },
        sessions: {
          create: {
            refreshTokenHash,
            refreshTokenExpiresAt,
            userAgent: req.headers["user-agent"],
            ip: req.ip,
          },
        },
      },
      include: { sessions: { take: 1, orderBy: { createdAt: "desc" } } },
    });

    const sessionId = user.sessions[0]?.id;
    const accessToken = signAccessToken({ sub: user.id, sid: sessionId });

    res.status(201).json({
      accessToken,
      refreshToken,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        pictureUrl: user.pictureUrl,
      },
    });
  } catch (error) {
    next(error as Error);
  }
});

authRouter.post("/auth/login", authRateLimit, async (req, res, next) => {
  try {
    const input = loginSchema.parse(req.body);
    const emailNormalized = input.email.trim().toLowerCase();

    const user = await prisma.user.findFirst({
      where: { emailNormalized },
      include: { credentials: true },
    });

    if (!user || !user.credentials) {
      throw errors.unauthorized("Invalid credentials", "INVALID_CREDENTIALS");
    }

    const ok = await verifyPassword(user.credentials.passwordHash, input.password);
    if (!ok) {
      throw errors.unauthorized("Invalid credentials", "INVALID_CREDENTIALS");
    }

    const refreshToken = generateRefreshToken();
    const refreshTokenHash = hashRefreshToken(refreshToken);
    const refreshTokenExpiresAt = refreshTokenExpiry();

    const session = await prisma.session.create({
      data: {
        userId: user.id,
        refreshTokenHash,
        refreshTokenExpiresAt,
        userAgent: req.headers["user-agent"],
        ip: req.ip,
      },
    });

    const accessToken = signAccessToken({ sub: user.id, sid: session.id });

    res.status(200).json({
      accessToken,
      refreshToken,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        pictureUrl: user.pictureUrl,
      },
    });
  } catch (error) {
    next(error as Error);
  }
});

authRouter.post("/auth/refresh", authRateLimit, async (req, res, next) => {
  try {
    const input = refreshSchema.parse(req.body);
    const refreshTokenHash = hashRefreshToken(input.refreshToken);
    const now = new Date();

    const session = await prisma.session.findFirst({
      where: {
        revokedAt: null,
        OR: [{ refreshTokenHash }, { previousRefreshTokenHash: refreshTokenHash }],
      },
    });

    if (!session) {
      throw errors.unauthorized("Invalid refresh token", "INVALID_REFRESH");
    }

    const isCurrentToken = session.refreshTokenHash === refreshTokenHash;
    const isPreviousToken = session.previousRefreshTokenHash === refreshTokenHash;

    if (isCurrentToken && session.refreshTokenExpiresAt <= now) {
      throw errors.unauthorized("Invalid refresh token", "INVALID_REFRESH");
    }

    if (isPreviousToken) {
      const overlapExpiresAt = session.previousRefreshTokenExpiresAt;
      if (!overlapExpiresAt || overlapExpiresAt <= now) {
        await prisma.session.update({
          where: { id: session.id },
          data: { revokedAt: now },
        });
        throw errors.unauthorized("Invalid refresh token", "INVALID_REFRESH");
      }
    }

    const newRefreshToken = generateRefreshToken();
    const newRefreshTokenHash = hashRefreshToken(newRefreshToken);
    const refreshTokenExpiresAt = refreshTokenExpiry();
    const previousRefreshTokenExpiresAt = refreshTokenOverlapExpiry();

    await prisma.session.update({
      where: { id: session.id },
      data: {
        previousRefreshTokenHash: session.refreshTokenHash,
        previousRefreshTokenExpiresAt,
        refreshTokenHash: newRefreshTokenHash,
        refreshTokenExpiresAt,
        lastUsedAt: now,
      },
    });

    const accessToken = signAccessToken({ sub: session.userId, sid: session.id });

    res.status(200).json({
      accessToken,
      refreshToken: newRefreshToken,
    });
  } catch (error) {
    next(error as Error);
  }
});

authRouter.post("/auth/logout", async (req, res, next) => {
  try {
    const input = logoutSchema.parse(req.body);
    const refreshTokenHash = hashRefreshToken(input.refreshToken);

    await prisma.session.updateMany({
      where: { refreshTokenHash, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    res.status(200).json({ ok: true });
  } catch (error) {
    next(error as Error);
  }
});
