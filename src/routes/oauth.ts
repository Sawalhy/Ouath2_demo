/**
 * OAuth Routes
 *
 * Handles OAuth login/signup flows for social providers (Google, etc.).
 *
 * Security Features:
 * 1. CSRF Protection via State Parameter:
 *    - Random state is generated and stored in a secure, HttpOnly cookie
 *    - State is verified on callback to prevent Login CSRF attacks
 *
 * 2. Code Interception Protection via PKCE:
 *    - Code verifier generated and stored in secure cookie
 *    - Code challenge (SHA-256 hash) sent to provider
 *    - Verifier required to exchange code - attacker cannot use intercepted code
 *
 * 3. Secure Cookie Configuration:
 *    - HttpOnly: JavaScript cannot access these cookies
 *    - SameSite=Lax: Protects against CSRF while allowing OAuth redirects
 *    - Secure: Only sent over HTTPS in production
 */

import { Router, Request, Response, NextFunction } from "express";
import { z } from "zod";
import { prisma } from "../db";
import { errors } from "../lib/errors";
import { signAccessToken } from "../lib/jwt";
import {
  generateRefreshToken,
  hashRefreshToken,
  refreshTokenExpiry,
} from "../lib/refreshToken";
import {
  getProvider,
  generateCodeVerifier,
  generateState,
  isProviderConfigured,
} from "../lib/oauth";

export const oauthRouter = Router();

// Cookie names for OAuth state
const STATE_COOKIE = "oauth_state";
const VERIFIER_COOKIE = "oauth_pkce_verifier";

// Cookie options for security
const cookieOptions = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  maxAge: 10 * 60 * 1000, // 10 minutes - enough for OAuth flow
  path: "/",
};

// Validation schemas
const callbackQuerySchema = z.object({
  code: z.string().min(1),
  state: z.string().min(1),
});

const callbackErrorSchema = z.object({
  error: z.string(),
  error_description: z.string().optional(),
});

/**
 * GET /auth/oauth/:provider/start
 *
 * Initiates the OAuth flow by redirecting to the provider's consent page.
 * Stores state and PKCE verifier in secure cookies for verification on callback.
 */
oauthRouter.get(
  "/auth/oauth/:provider/start",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { provider: providerName } = req.params;

      // Check if provider is configured
      if (!isProviderConfigured(providerName)) {
        throw errors.badRequest(
          `Provider '${providerName}' is not configured`,
          "PROVIDER_NOT_CONFIGURED"
        );
      }

      const provider = getProvider(providerName);
      if (!provider) {
        throw errors.badRequest(
          `Unknown provider: ${providerName}`,
          "UNKNOWN_PROVIDER"
        );
      }

      // Generate CSRF state and PKCE verifier
      const state = generateState();
      const codeVerifier = generateCodeVerifier();

      // Store in secure cookies (not accessible to JavaScript)
      res.cookie(STATE_COOKIE, state, cookieOptions);
      res.cookie(VERIFIER_COOKIE, codeVerifier, cookieOptions);

      // Generate authorization URL with PKCE challenge
      const authUrl = provider.getAuthorizationUrl({
        state,
        codeVerifier,
      });

      // Redirect to provider's consent page
      res.redirect(authUrl);
    } catch (error) {
      next(error as Error);
    }
  }
);

/**
 * GET /auth/oauth/:provider/callback
 *
 * Handles the OAuth callback from the provider.
 * Verifies state (CSRF protection), exchanges code using PKCE verifier,
 * and creates/logs in the user.
 */
oauthRouter.get(
  "/auth/oauth/:provider/callback",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { provider: providerName } = req.params;

      // Check for OAuth error response
      const errorParse = callbackErrorSchema.safeParse(req.query);
      if (errorParse.success && errorParse.data.error) {
        throw errors.badRequest(
          `OAuth error: ${errorParse.data.error_description || errorParse.data.error}`,
          "OAUTH_ERROR"
        );
      }

      // Validate callback parameters
      const queryParse = callbackQuerySchema.safeParse(req.query);
      if (!queryParse.success) {
        throw errors.badRequest("Invalid callback parameters", "INVALID_CALLBACK");
      }

      const { code, state } = queryParse.data;

      // Get state and verifier from cookies
      const storedState = req.cookies?.[STATE_COOKIE];
      const codeVerifier = req.cookies?.[VERIFIER_COOKIE];

      // Clear OAuth cookies immediately (single use)
      res.clearCookie(STATE_COOKIE, { path: "/" });
      res.clearCookie(VERIFIER_COOKIE, { path: "/" });

      // ===============================================
      // CSRF Protection: Verify state parameter
      // ===============================================
      // If state doesn't match, this could be a Login CSRF attack where
      // an attacker tricks the user into logging into the attacker's account.
      if (!storedState || state !== storedState) {
        throw errors.forbidden(
          "Invalid state parameter - possible CSRF attack",
          "INVALID_STATE"
        );
      }

      // ===============================================
      // PKCE Protection: Verify we have the code verifier
      // ===============================================
      // Without the verifier, we cannot exchange the code.
      // This protects against authorization code interception.
      if (!codeVerifier) {
        throw errors.forbidden(
          "Missing PKCE verifier - cannot complete authentication",
          "MISSING_PKCE_VERIFIER"
        );
      }

      // Get provider
      const provider = getProvider(providerName);
      if (!provider) {
        throw errors.badRequest(
          `Unknown provider: ${providerName}`,
          "UNKNOWN_PROVIDER"
        );
      }

      // Exchange code for tokens (using PKCE verifier)
      const tokens = await provider.exchangeCodeForTokens({
        code,
        codeVerifier,
      });

      // Get user profile from provider
      const profile = await provider.getUserProfile(tokens);

      // Find or create user
      const { user, isNewUser } = await findOrCreateOAuthUser(
        providerName,
        profile
      );

      // Create session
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

      // Return tokens as JSON
      // In a real app with frontend, you might redirect with tokens in fragment
      // or set them as secure cookies
      res.status(isNewUser ? 201 : 200).json({
        accessToken,
        refreshToken,
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          pictureUrl: user.pictureUrl,
        },
        isNewUser,
      });
    } catch (error) {
      next(error as Error);
    }
  }
);

/**
 * Find existing user by OAuth account or create new user.
 * Implements the linking policy from DESIGN.md:
 * - If (provider, providerUserId) exists: log in that user
 * - If email matches existing user: return 409 (must link explicitly)
 * - Otherwise: create new user
 */
async function findOrCreateOAuthUser(
  provider: string,
  profile: { providerUserId: string; email?: string; name?: string; pictureUrl?: string }
): Promise<{ user: { id: string; email: string | null; name: string | null; pictureUrl: string | null }; isNewUser: boolean }> {
  // Check if OAuth account already exists
  const existingOAuth = await prisma.oAuthAccount.findUnique({
    where: {
      provider_providerUserId: {
        provider,
        providerUserId: profile.providerUserId,
      },
    },
    include: { user: true },
  });

  if (existingOAuth) {
    // User exists with this OAuth account - log them in
    return { user: existingOAuth.user, isNewUser: false };
  }

  // Check if email matches existing user (potential conflict)
  if (profile.email) {
    const emailNormalized = profile.email.trim().toLowerCase();
    const existingUser = await prisma.user.findFirst({
      where: { emailNormalized },
    });

    if (existingUser) {
      // Email exists but not linked to this OAuth account
      // Per DESIGN.md: return 409 and require explicit linking
      throw errors.conflict(
        "An account with this email already exists. Please log in with your existing credentials and link this provider from your account settings.",
        "EMAIL_EXISTS_NEEDS_LINKING"
      );
    }
  }

  // Create new user with OAuth account
  const emailNormalized = profile.email?.trim().toLowerCase();

  const newUser = await prisma.user.create({
    data: {
      email: profile.email,
      emailNormalized,
      name: profile.name,
      pictureUrl: profile.pictureUrl,
      oauthAccounts: {
        create: {
          provider,
          providerUserId: profile.providerUserId,
        },
      },
    },
  });

  return { user: newUser, isNewUser: true };
}
