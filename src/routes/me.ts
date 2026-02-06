import { Router } from "express";
import { prisma } from "../db";
import { requireAuth } from "../middleware/auth";
import { errors } from "../lib/errors";

export const meRouter = Router();

meRouter.get("/me", requireAuth, async (req, res, next) => {
  try {
    const userId = req.auth?.userId;
    if (!userId) {
      throw errors.unauthorized("Missing auth context", "AUTH_REQUIRED");
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user) {
      throw errors.notFound("User not found", "USER_NOT_FOUND");
    }

    res.status(200).json({
      id: user.id,
      email: user.email,
      name: user.name,
      pictureUrl: user.pictureUrl,
    });
  } catch (error) {
    next(error as Error);
  }
});
