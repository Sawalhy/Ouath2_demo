/**
 * OAuth Provider Abstraction
 *
 * This interface allows adding new OAuth providers without modifying core logic.
 * Each provider implements this interface to standardize the OAuth flow.
 */

export interface OAuthUserProfile {
  providerUserId: string;
  email?: string;
  emailVerified?: boolean;
  name?: string;
  pictureUrl?: string;
}

export interface OAuthTokens {
  accessToken: string;
  refreshToken?: string;
  idToken?: string;
  expiresIn?: number;
}

export interface OAuthStartParams {
  /** PKCE code verifier (generated per request) */
  codeVerifier: string;
  /** State parameter for CSRF protection */
  state: string;
  /** Optional: for linking flow, include user context */
  linkingUserId?: string;
}

export interface OAuthCallbackParams {
  /** Authorization code from provider */
  code: string;
  /** PKCE code verifier (from cookie/session) */
  codeVerifier: string;
}

export interface OAuthProvider {
  /** Provider identifier (e.g., "google", "facebook") */
  readonly name: string;

  /**
   * Generate the authorization URL to redirect user to provider's consent page.
   * Includes PKCE challenge and state parameter.
   */
  getAuthorizationUrl(params: OAuthStartParams): string;

  /**
   * Exchange authorization code for tokens.
   * Uses PKCE verifier for code interception protection.
   */
  exchangeCodeForTokens(params: OAuthCallbackParams): Promise<OAuthTokens>;

  /**
   * Fetch user profile from provider using the access token (or ID token for OIDC).
   */
  getUserProfile(tokens: OAuthTokens): Promise<OAuthUserProfile>;
}
