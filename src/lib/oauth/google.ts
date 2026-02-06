/**
 * Google OAuth 2.0 / OpenID Connect Provider
 *
 * Implements the OAuth provider interface for Google Sign-In.
 * Uses Authorization Code flow with PKCE for enhanced security.
 *
 * Google OIDC endpoints:
 * - Authorization: https://accounts.google.com/o/oauth2/v2/auth
 * - Token: https://oauth2.googleapis.com/token
 * - UserInfo: https://openidconnect.googleapis.com/v1/userinfo
 *
 * Reference: https://developers.google.com/identity/openid-connect/openid-connect
 */

import {
  OAuthProvider,
  OAuthStartParams,
  OAuthCallbackParams,
  OAuthTokens,
  OAuthUserProfile,
} from "./types";
import { generateCodeChallenge } from "./pkce";
import { oauthConfig } from "./config";

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";

export class GoogleProvider implements OAuthProvider {
  readonly name = "google";

  getAuthorizationUrl(params: OAuthStartParams): string {
    const { clientId, redirectUri } = oauthConfig.google;
    const codeChallenge = generateCodeChallenge(params.codeVerifier);

    const searchParams = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: "openid email profile",
      state: params.state,
      code_challenge: codeChallenge,
      code_challenge_method: "S256",
      // Prompt for consent to ensure we get fresh tokens
      prompt: "consent",
      // Request offline access for refresh token (optional)
      access_type: "offline",
    });

    return `${GOOGLE_AUTH_URL}?${searchParams.toString()}`;
  }

  async exchangeCodeForTokens(params: OAuthCallbackParams): Promise<OAuthTokens> {
    const { clientId, clientSecret, redirectUri } = oauthConfig.google;

    const body = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
      code: params.code,
      code_verifier: params.codeVerifier,
    });

    const response = await fetch(GOOGLE_TOKEN_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: body.toString(),
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Google token exchange failed: ${response.status} - ${errorText}`);
    }

    const data = await response.json();

    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      idToken: data.id_token,
      expiresIn: data.expires_in,
    };
  }

  async getUserProfile(tokens: OAuthTokens): Promise<OAuthUserProfile> {
    // For Google OIDC, we can decode the ID token for basic claims
    // But we'll also call userinfo for completeness and reliability
    const response = await fetch(GOOGLE_USERINFO_URL, {
      headers: {
        Authorization: `Bearer ${tokens.accessToken}`,
      },
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Google userinfo failed: ${response.status} - ${errorText}`);
    }

    const data = await response.json();

    return {
      providerUserId: data.sub, // Google's stable user ID
      email: data.email,
      emailVerified: data.email_verified,
      name: data.name,
      pictureUrl: data.picture,
    };
  }
}

export const googleProvider = new GoogleProvider();
