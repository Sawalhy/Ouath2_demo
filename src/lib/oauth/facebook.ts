/**
 * Facebook OAuth 2.0 Provider
 *
 * Implements the OAuth provider interface for Facebook Login.
 * Uses Authorization Code flow with PKCE for enhanced security.
 *
 * Facebook OAuth endpoints:
 * - Authorization: https://www.facebook.com/v18.0/dialog/oauth
 * - Token: https://graph.facebook.com/v18.0/oauth/access_token
 * - UserInfo: https://graph.facebook.com/me
 *
 * Reference: https://developers.facebook.com/docs/facebook-login/guides/advanced/manual-flow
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

const FACEBOOK_AUTH_URL = "https://www.facebook.com/v18.0/dialog/oauth";
const FACEBOOK_TOKEN_URL = "https://graph.facebook.com/v18.0/oauth/access_token";
const FACEBOOK_USERINFO_URL = "https://graph.facebook.com/me";

export class FacebookProvider implements OAuthProvider {
  readonly name = "facebook";

  getAuthorizationUrl(params: OAuthStartParams): string {
    const { clientId, redirectUri } = oauthConfig.facebook;
    const codeChallenge = generateCodeChallenge(params.codeVerifier);

    const searchParams = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: "email,public_profile",
      state: params.state,
      code_challenge: codeChallenge,
      code_challenge_method: "S256",
    });

    return `${FACEBOOK_AUTH_URL}?${searchParams.toString()}`;
  }

  async exchangeCodeForTokens(params: OAuthCallbackParams): Promise<OAuthTokens> {
    const { clientId, clientSecret, redirectUri } = oauthConfig.facebook;

    const searchParams = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      code: params.code,
      code_verifier: params.codeVerifier,
    });

    const response = await fetch(`${FACEBOOK_TOKEN_URL}?${searchParams.toString()}`, {
      method: "GET",
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Facebook token exchange failed: ${response.status} - ${errorText}`);
    }

    const data = await response.json();

    return {
      accessToken: data.access_token,
      expiresIn: data.expires_in,
    };
  }

  async getUserProfile(tokens: OAuthTokens): Promise<OAuthUserProfile> {
    // Request user profile with email and profile picture
    const fields = "id,name,email,picture.type(large)";
    const url = `${FACEBOOK_USERINFO_URL}?fields=${encodeURIComponent(fields)}&access_token=${encodeURIComponent(tokens.accessToken)}`;

    const response = await fetch(url);

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Facebook userinfo failed: ${response.status} - ${errorText}`);
    }

    const data = await response.json();

    return {
      providerUserId: data.id, // Facebook's user ID
      email: data.email,
      emailVerified: !!data.email, // Facebook only returns verified emails
      name: data.name,
      pictureUrl: data.picture?.data?.url,
    };
  }
}

export const facebookProvider = new FacebookProvider();
