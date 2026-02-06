/**
 * OAuth Provider Configuration
 *
 * Loads OAuth credentials from environment variables.
 * Each provider needs: client ID, client secret, and redirect URI.
 */

import { z } from "zod";

const oauthEnvSchema = z.object({
  // Google OAuth (optional - only required if using Google login)
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  GOOGLE_REDIRECT_URI: z.string().optional(),
  // Facebook OAuth (optional - only required if using Facebook login)
  FACEBOOK_CLIENT_ID: z.string().optional(),
  FACEBOOK_CLIENT_SECRET: z.string().optional(),
  FACEBOOK_REDIRECT_URI: z.string().optional(),
});

const parsed = oauthEnvSchema.safeParse(process.env);

if (!parsed.success) {
  console.warn("OAuth config warning:", parsed.error.issues);
}

const env = parsed.success ? parsed.data : {};

export const oauthConfig = {
  google: {
    clientId: env.GOOGLE_CLIENT_ID || "",
    clientSecret: env.GOOGLE_CLIENT_SECRET || "",
    redirectUri: env.GOOGLE_REDIRECT_URI || "http://localhost:3000/auth/oauth/google/callback",
  },
  facebook: {
    clientId: env.FACEBOOK_CLIENT_ID || "",
    clientSecret: env.FACEBOOK_CLIENT_SECRET || "",
    redirectUri: env.FACEBOOK_REDIRECT_URI || "http://localhost:3000/auth/oauth/facebook/callback",
  },
};

/**
 * Check if a provider is properly configured
 */
export function isProviderConfigured(provider: string): boolean {
  switch (provider) {
    case "google":
      return !!(oauthConfig.google.clientId && oauthConfig.google.clientSecret);
    case "facebook":
      return !!(oauthConfig.facebook.clientId && oauthConfig.facebook.clientSecret);
    default:
      return false;
  }
}
